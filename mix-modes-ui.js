/* Music Mix – separate Spielzentrale & Controller für die Quiz-Spielmodi.
   Die vorhandene Lobby, Supabase-Verbindung, Musik und Ergebnisansicht werden wiederverwendet. */
(() => {
  "use strict";
  const core=window.MixModesCore;
  let timer=null, reading=false, advancing=false, acting=false, lastSync=0, stepRetryAt=0;
  let audioSession="", audioStopKey="", audioFadeKey="";
  let phoneSignature="", phoneDraft="", phoneDraftKey="", phoneError="";
  let boardPhase="", boardSession="";
  const esc=value=>escapeHtml(value), name=(lobby,id)=>lobby.players.find(p=>p.id===id)?.name||"Spieler";
  const quiz=lobby=>lobby?.game_state?.quiz;
  const isQuiz=lobby=>core.known(lobby?.game_state?.game_mode)&&Boolean(quiz(lobby));
  const ready=()=>["tablet-game","phone-game"].includes(currentView)&&currentLobby?.status==="started"&&isQuiz(currentLobby);
  const onBoard=()=>currentView==="tablet-game"&&!currentPlayer;
  const session=lobby=>String(lobby.game_state.round_session);
  const trackKey=lobby=>JSON.stringify([session(lobby),lobby.round_number,lobby.current_card?.song?.spotifyId,lobby.game_state.music_attempt||0]);
  const displayStage=q=>q.stage==="reveal-fade"?"reveal":q.stage;
  const stageKey=lobby=>JSON.stringify([session(lobby),lobby.round_number,displayStage(quiz(lobby)),quiz(lobby).buzzer,lobby.game_state.music_attempt||0]);
  const isPaused=lobby=>Boolean(lobby.game_state.pause);
  const left=lobby=>Math.max(0,lobby.game_state.music_problem?Number(lobby.game_state.music_problem.remaining)||0:isPaused(lobby)?Number(lobby.game_state.pause.remaining)||0:quiz(lobby).endsAt-Date.now());
  const phaseLabel=q=>({intro:"Mach dich bereit",prepare:"Nächster Song",guess:"Schätzrunde",buzz:"Buzzer frei", "duel-answer":"Antwort läuft","clip-a":"Song A", "fade-a":"Song A endet",gap:"Kurze Pause","prepare-b":"Song B", "clip-b":"Song B","fade-b":"Song B endet",choose:"Entscheide dich","fade-result":"Auswertung",reveal:"Auflösung","reveal-fade":"Auflösung",interlude:"Nächste Runde",finished:"Spiel beendet"}[q.stage]||"");
  const taskLabel=q=>q.question.task==="title"?"Titel":"Interpret";
  const taskObject=q=>q.question.task==="title"?"Titel":"Interpreten";
  const participants=lobby=>core.participants(lobby);
  const ids=lobby=>participants(lobby).map(p=>p.id);
  const tie=lobby=>lobby.game_state?.phase==="tiebreak";
  const roundLabel=lobby=>tie(lobby)?("STECHEN · "+placementLabel(lobby)):("RUNDE "+lobby.round_number+" / "+quiz(lobby).total);
  const ownAnswer=(lobby,id)=>core.own(quiz(lobby).answers,id);
  const allSubmitted=lobby=>core.count(quiz(lobby));
  function audio(lobby){
    const q=quiz(lobby),m=window.HitsterMusicSettings;
    if(!m)return;
    if(audioSession!==session(lobby)){audioSession=session(lobby);audioStopKey="";audioFadeKey="";}
    if(q.stage==="intro")return;
    if(lobby.status==="finished"){m.syncWindowGame(lobby);return;}
    // In einer tatsächlich stillen Phase keine fremde Audio-Sitzung pausieren.
    const mutedPause=isPaused(lobby)&&!core.isPlaying(q);
    const audioLobby=mutedPause?{...lobby,game_state:{...lobby.game_state,pause:null}}:lobby;
    m.syncWindowGame(audioLobby);
    const key=trackKey(lobby);
    if(["fade-a","fade-b","fade-result","reveal-fade"].includes(q.stage)&&audioFadeKey!==key){
      audioFadeKey=key;m.beginWindowRevealFade?.(lobby);
    }
    const stopStage=state=>["gap","interlude"].includes(quiz(state).stage)||(["choose","reveal"].includes(quiz(state).stage)&&state.current_card?.revealed);
    if(stopStage(lobby)&&audioStopKey!==key){
      audioStopKey=key;
      // Ende der Fade-Phase: eigenes Spotify-Fenster entladen, offen lassen.
      Promise.resolve(m.endTurnPlayback?.(audioLobby)).then(ok=>{
        if(ok)return;
        setTimeout(()=>{
          if(!onBoard()||!isQuiz(currentLobby)||currentLobby.status!=="started"||trackKey(currentLobby)!==key||!stopStage(currentLobby)||isPaused(currentLobby))return;
          Promise.resolve(m.endTurnPlayback?.(currentLobby)).catch(console.warn);
        },750);
      }).catch(console.warn);
    }
  }
  function apply(result){
    if(!result||!currentLobby||result.id!==currentLobby.id)return;
    if(result.status==="waiting"){currentLobby=result;handleLobbyUpdate(result.code,result);return;}
    if(!sameGame(currentLobby,result))return;
    if(isQuiz(result)&&isQuiz(currentLobby)&&Number(quiz(result).rev)<Number(quiz(currentLobby).rev))return;
    currentLobby=result;
    if(onBoard())renderBoard(result);else if(currentView==="phone-game"&&currentPlayer)renderPhone(result);
  }
  async function refresh(){
    if(reading||advancing||acting||!ready())return;reading=true;
    const initial=currentLobby, startRev=quiz(initial).rev;
    try{
      const {data,error}=await db.from("game_lobbies").select("*").eq("id",initial.id).single();
      if(error)throw error;
      if(!ready()||currentLobby.id!==initial.id||!sameGame(initial,currentLobby))return;
      // Ein jüngeres Realtime-Ereignis hat Vorrang vor einer älteren Abfrage.
      if(quiz(currentLobby).rev>startRev&&data?.status!=="waiting"&&Number(quiz(data)?.rev)<quiz(currentLobby).rev)return;
      if(data?.status==="waiting"||Number(quiz(data)?.rev)>quiz(currentLobby).rev||data?.status!==currentLobby.status)apply(data);
      document.querySelectorAll(".mm-connection").forEach(el=>{el.hidden=true;});
    }catch(error){console.warn("Music Mix – Verbindungsprüfung",error);document.querySelectorAll(".mm-connection").forEach(el=>{el.hidden=false;});}
    finally{reading=false;}
  }
  async function step(){
    if(!ready()||!onBoard()||advancing||Date.now()<stepRetryAt||!core.due(currentLobby))return;
    advancing=true;const initial=currentLobby;
    try{
      const {data,error}=await db.from("game_lobbies").select("*").eq("id",initial.id).single();
      if(error)throw error;
      if(!ready()||!onBoard()||!sameGame(initial,data)||!sameGame(initial,currentLobby))return;
      if(!core.due(data)){apply(data);return;}
      const patch=core.advance(data);
      if(!patch)return;
      const result=await guardedWrite(data,patch);
      if(result)apply(result);else await new Promise(r=>setTimeout(r,150));
    }catch(error){
      stepRetryAt=Date.now()+1100;
      console.error("Music Mix – Rundenwechsel",error);
      document.querySelectorAll(".mm-connection").forEach(el=>{el.hidden=false;el.textContent="Rundenwechsel wird erneut versucht …";});
    }finally{advancing=false;}
  }
  async function action(type,value){
    if(!ready()||!currentPlayer||acting)return;
    const initial=currentLobby, expected=core.signature(initial), initialStage=quiz(initial).stage, initialSince=quiz(initial).since, player=currentPlayer.id;
    acting=true;phoneError="";updatePhoneBusy();
    try{
      for(let attempt=0;attempt<8;attempt++){
        const {data:lobby,error}=await db.from("game_lobbies").select("*").eq("id",initial.id).single();
        if(error)throw error;
        if(!ready()||!sameGame(initial,lobby)||!core.sameTurn(lobby,expected)||currentPlayer?.id!==player)return;
        // Alte Buzzer- und Antwortklicks dürfen nicht in einer neuen Phase landen.
        if(!["pause","resume"].includes(type)&&(initialStage!==quiz(lobby).stage||initialSince!==quiz(lobby).since)){apply(lobby);return;}
        const patch=core.act(lobby,player,type,value);
        if(!patch){apply(lobby);return;}
        const result=await guardedWrite(lobby,patch);
        if(result){apply(result);return;}
        await new Promise(r=>setTimeout(r,25+Math.random()*65));
      }
      phoneError="Die Verbindung ist gerade ausgelastet. Bitte erneut versuchen.";
    }catch(error){console.warn(error);phoneError="Antwort nicht bestätigt. Bitte erneut versuchen.";}
    finally{acting=false;if(ready()&&currentPlayer)renderPhone(currentLobby);updatePhoneBusy();}
  }
  function updatePhoneBusy(){
    const phone=document.querySelector("#mm-phone");if(!phone)return;
    phone.classList.toggle("mm-busy",acting);
    for(const b of phone.querySelectorAll("[data-mm-action],button[type=submit]")){
      if(acting&&!b.disabled){b.disabled=true;b.dataset.mmBusy="1";}
      else if(!acting&&b.dataset.mmBusy==="1"){b.disabled=false;delete b.dataset.mmBusy;}
    }
    const error=phone.querySelector(".mm-phone-error");if(error){error.textContent=phoneError;error.hidden=!phoneError;}
  }
  function tick(){
    if(!ready()){
      clearInterval(timer);timer=null;return;
    }
    const lobby=currentLobby,q=quiz(lobby),seconds=Math.ceil(left(lobby)/1000);
    const fraction=Math.max(0,Math.min(1,left(lobby)/Math.max(1,q.endsAt-q.since)));
    document.querySelectorAll("[data-mm-time]").forEach(el=>el.textContent=String(seconds).padStart(2,"0"));
    document.querySelectorAll("[data-mm-progress]").forEach(el=>el.style.setProperty("--mm-progress",fraction));
    document.querySelectorAll("[data-mm-count]").forEach(el=>el.textContent=allSubmitted(lobby)+" / "+participants(lobby).length);
    if(onBoard()&&core.due(lobby))void step();
    if(Date.now()-lastSync>2200){lastSync=Date.now();void refresh();}
  }
  function startTick(){if(!timer){lastSync=Date.now();timer=setInterval(tick,180);}tick();}
  function waveform(){
    return `<div class="mm-wave" aria-hidden="true">${Array.from({length:35},(_,i)=>`<i style="--h:${18+((i*37+13)%75)}%;--d:${(i%9)*-0.113}s;--s:${.65+(i%6)*.14}s"></i>`).join("")}</div>`;
  }
  function timerRing(content,kind=""){
    return `<div class="mm-instrument ${kind}" data-mm-progress><div class="mm-instrument-edge"></div><div class="mm-instrument-inner">${content}</div></div>`;
  }
  function songLine(song){return `<div class="mm-track"><div class="mm-track-artist">${esc(song.artist)}</div><div class="mm-track-title">${esc(song.title)}</div></div>`;}
  function resultTiles(lobby){
    const q=quiz(lobby),sum=q.summary;if(!sum)return "";
    const eligible=participants(lobby);
    return `<div class="mm-result-grid" style="--cols:${Math.min(4,eligible.length)}">${eligible.map(p=>{
      const a=sum.answers[p.id], points=a?.points||0, val=q.mode==="nearest"?(a?.value===null?"–":a?.value):q.mode==="compare"?(a?.value?.toUpperCase()||"–"):a?.result==="correct"?"Richtig":a?.result==="wrong"?"Falsch":a?.result==="timeout"?"Zeit abgelaufen":"–";
      const sub=q.mode==="nearest"&&a?.diff!==null?(a.diff===0?"Exakt":Math.abs(a.diff)+" Jahre daneben"):q.mode==="compare"?(a?.value?"Song "+a.value.toUpperCase():"Keine Antwort"):q.mode==="duel"&&a?.value!==null?String(q.question.choices[a.value]||""):"";
      return `<div class="mm-result-tile ${points?"won":""}"><small>${esc(p.name)}</small><strong>${esc(val)}</strong><span>${esc(sub)}</span><b>${points?"+"+points+" Pkt.":"0 Pkt."}</b></div>`;
    }).join("")}</div>`;
  }
  function scoreStrip(lobby){
    const q=quiz(lobby), eligible=new Set(ids(lobby));
    return lobby.players.map((p,i)=>{
      const points=q.scores[p.id]||0,has=ownAnswer(lobby,p.id),locked=q.locked?.includes(p.id),buzz=q.buzzer===p.id;
      const won=displayStage(q)==="reveal"&&(q.summary?.answers[p.id]?.points||0)>0;
      const group=tie(lobby)?lobby.game_state.placement_groups?.find(g=>g.includes(p.id)):null;
      const status=!eligible.has(p.id)?(group?.length===1?"Platziert":"Wartet"):displayStage(q)==="reveal"?won?"+"+q.summary.answers[p.id].points:"":q.mode==="duel"?buzz?"Am Buzzer":locked?"Versuch vorbei":"":has?"Bereit":"";
      const base=lobby.game_state.placement_base_scores?.[p.id],extra=base==null?0:points-base;
      const score=tie(lobby)&&base!=null?String(base)+(extra?" (+"+extra+")":""):points;
      return `<div class="mm-score ${won?"won":""} ${buzz?"buzzed":""} ${eligible.has(p.id)?"":"mm-spectator"}" style="--player:${["#e2b27a","#87cee8","#d2b3f4","#9fdab7","#f2aaab","#c9c5eb","#e2d991","#8fc5ba"][i%8]}"><div class="mm-avatar">${esc(Array.from(p.name||"?")[0].toUpperCase())}</div><div class="mm-score-text"><strong>${esc(p.name)}</strong><small>${status||"&nbsp;"}</small></div><b>${score}</b></div>`;
    }).join("");
  }
  function comparisonCard(song,letter,active,reveal,correct){
    return `<article class="mm-compare-card ${active?"active":""} ${reveal?"open":""} ${correct?"older":""} ${letter.toLowerCase()}"><div class="mm-compare-inner">${reveal?`<span class="mm-compare-letter">Song ${letter}</span><strong class="mm-compare-year">${esc(song.year)}</strong>${songLine(song)}${correct?'<div class="mm-older">Älterer Song</div>':""}`:`<div class="mm-compare-side">${letter}</div><div class="mm-compare-caption">${active?"Läuft gerade":"Song "+letter}</div>`}</div></article>`;
  }
  function boardBody(lobby){
    const q=quiz(lobby),s=q.stage,qu=q.question, r=displayStage(q)==="reveal";
    if(s==="interlude")return `<div class="mm-intro mm-enter"><div class="mm-intro-emblem">♫</div><h1>${tie(lobby)?"Stechrunde":"Nächste Runde"}</h1><p>${tie(lobby)?esc(placementLabel(lobby))+" · "+esc(participants(lobby).map(p=>p.name).join(" & ")):("Runde "+(lobby.round_number+1)+" / "+q.total)}</p></div>`;
    if(s==="intro"){
      return `<div class="mm-intro mm-enter"><div class="mm-intro-emblem">${q.mode==="nearest"?"19<span>··</span>":q.mode==="duel"?"♫":"A <small>vs</small> B"}</div><h1>${esc(core.MODES[q.mode].label)}</h1><p>${esc(core.MODES[q.mode].hint)}</p><p class="mm-intro-rounds">${q.total} Runden · ${lobby.players.length} Spieler</p></div>`;
    }
    if(q.mode==="nearest"){
      if(r)return `<div class="mm-resolve mm-enter"><div class="mm-year-reveal">${esc(qu.a.year)}</div>${songLine(qu.a)}<div class="mm-result-caption">${q.summary.winners.length?esc(q.summary.winners.map(id=>name(lobby,id)).join(" & "))+(q.summary.winners.length>1?" liegen":" liegt")+" am nächsten":"Keine Schätzung abgegeben"}</div>${resultTiles(lobby)}</div>`;
      return `<div class="mm-question mm-enter"><h2>${s==="fade-result"?"Schätzungen werden ausgewertet":"Aus welchem Jahr ist dieser Song?"}</h2>${timerRing(`<div class="mm-year-placeholder">19•• / 20••</div><div class="mm-time-number" data-mm-time>00</div><span class="mm-time-unit">${s==="prepare"?"Gleich geht’s los":"Sekunden"}</span>`,"chronograph")}${waveform()}<div class="mm-subtitle">${s==="guess"?'<span data-mm-count>0</span> Schätzungen abgegeben':s==="fade-result"?"Die Auflösung folgt":"Hör genau hin"}</div></div>`;
    }
    if(q.mode==="duel"){
      if(r)return `<div class="mm-resolve mm-enter"><div class="mm-result-caption">${q.summary.winners.length?esc(name(lobby,q.summary.winners[0]))+" gewinnt den Punkt":"Kein Punkt in dieser Runde"}</div><div class="mm-duel-reveal">${songLine(qu.a)}<small>${esc(qu.a.year)}</small></div>${resultTiles(lobby)}</div>`;
      const claimed=s==="duel-answer";
      return `<div class="mm-question mm-duel-question mm-enter"><h2>${s==="fade-result"?"Antwort wird aufgelöst":claimed?esc(name(lobby,q.buzzer))+" ist am Buzzer":s==="prepare"?"Bereit für den nächsten Song?":"Wer kennt den "+esc(taskObject(q))+"?"}</h2>${timerRing(`<div class="mm-buzzer-medal">${claimed?esc(Array.from(name(lobby,q.buzzer))[0]):"♫"}</div><div class="mm-time-number" data-mm-time>00</div><span class="mm-time-unit">${claimed?"Antwortzeit":s==="buzz"?"Buzzer offen":"Sekunden"}</span>`,"duel-ring")}${waveform()}<div class="mm-subtitle">${claimed?esc(taskLabel(q))+" am Smartphone auswählen":s==="buzz"?"Jetzt am Smartphone buzzern":s==="fade-result"?"Die Auflösung folgt":"Hör genau hin"}</div></div>`;
    }
    const aActive=["prepare","clip-a","fade-a"].includes(s),bActive=["prepare-b","clip-b","fade-b","choose"].includes(s);
    return `<div class="mm-comparison mm-enter"><h2>${r?"Welcher Song erschien zuerst?":s==="choose"?"Welcher Song ist älter?":s==="gap"?"Gleich folgt Song B":aActive?"Hör dir Song A an":"Hör dir Song B an"}</h2><div class="mm-comparison-pair">${comparisonCard(qu.a,"A",aActive,r,r&&q.summary.correct==="a")}${r?'<span class="mm-versus">VS</span>':`<div class="mm-compare-clock" data-mm-progress><div><b data-mm-time>00</b><small>${s==="gap"?"Pause":"Sek."}</small></div></div>`}${comparisonCard(qu.b,"B",bActive,r,r&&q.summary.correct==="b")}</div>${r?resultTiles(lobby):s==="choose"?'<div class="mm-subtitle"><span data-mm-count>0</span> Antworten abgegeben</div>':waveform()}</div>`;
  }
  function renderBoard(lobby){
    rememberLobbySongHistory(lobby);
    if(lobby.status==="finished"){
      audio(lobby);renderGameResults(lobby);return;
    }
    const q=quiz(lobby);if(!q)return;
    document.body.classList.add("board-active");
    ensureBoardFullscreenButton();
    let board=document.querySelector("#mm-board");
    if(!board||boardSession!==session(lobby)){
      boardSession=session(lobby);boardPhase="";
      app.innerHTML=`<section id="mm-board" class="mm-board mm-${q.mode}" aria-label="${esc(core.MODES[q.mode].label)}"><div class="mm-room"></div><header class="mm-header"><div class="mm-brand">Music <b>Mix</b></div><div class="mm-mode-name">${esc(core.MODES[q.mode].label)}</div><div class="mm-round-number"></div></header><main class="mm-stage"></main><footer class="mm-scores"></footer><div class="mm-connection" hidden>Verbindung wird überprüft …</div><div class="mm-pause" hidden></div></section>`;
      board=document.querySelector("#mm-board");
    }
    const key=stageKey(lobby);
    if(boardPhase!==key){
      boardPhase=key;board.querySelector(".mm-stage").innerHTML=boardBody(lobby);
      board.classList.toggle("mm-revealed",displayStage(q)==="reveal");
      board.classList.toggle("mm-duel-claimed",q.stage==="duel-answer");
    }
    board.classList.toggle("mm-listening",core.isPlaying(q));
    board.querySelector(".mm-round-number").innerHTML=tie(lobby)?`<small>STECHEN</small><strong>${esc(placementLabel(lobby))}</strong>`:`<small>RUNDE</small><strong>${lobby.round_number} / ${q.total}</strong>`;
    const footer=board.querySelector(".mm-scores"), scores=scoreStrip(lobby);
    if(footer.dataset.signature!==scores){footer.dataset.signature=scores;footer.innerHTML=scores;footer.style.setProperty("--score-cols",Math.min(4,lobby.players.length));}
    const pause=board.querySelector(".mm-pause");
    pause.hidden=!isPaused(lobby);
    board.classList.toggle("mm-paused",isPaused(lobby));
    if(isPaused(lobby))pause.innerHTML=`<div><div class="mm-pause-icon">Ⅱ</div><h2>Spiel pausiert</h2><p>${esc(name(lobby,lobby.game_state.pause.by))} hat die Runde angehalten.</p><small>${core.isPlaying(q)?lobby.game_state.music_playback==="window"&&window.HitsterMusicSettings?.pauseHelperAvailable?.()?"Musik wird über den Audio Helper angehalten.":"Musik bitte bei Bedarf manuell pausieren.":""}</small></div>`;
    syncMusicProblemBoard(lobby,board);
    audio(lobby);startTick();
  }
  function button(action,label,value="",disabled=false,extra=""){
    return `<button type="button" class="mm-button ${extra}" data-mm-action="${action}" data-mm-value="${esc(value)}" ${disabled?"disabled":""}>${label}</button>`;
  }
  function phoneContent(lobby,id){
    const q=quiz(lobby),s=q.stage,qu=q.question,answered=ownAnswer(lobby,id),p=ids(lobby);
    if(tie(lobby)&&!p.includes(id)){
      const group=lobby.game_state.placement_groups?.find(g=>g.includes(id));
      return `<div class="mm-phone-message"><div class="mm-phone-disc">♫</div><h2>${group?.length===1?"Dein Platz steht fest":"Du wartest auf dein Stechen"}</h2><p>Aktuell: ${esc(placementLabel(lobby))}.</p></div>`;
    }
    if(s==="intro")return `<div class="mm-phone-message"><strong>${esc(core.MODES[q.mode].label)}</strong><p>${esc(core.MODES[q.mode].hint)}</p><p>Mach dich bereit.</p></div>`;
    if(s==="interlude")return `<div class="mm-phone-message"><div class="mm-phone-disc">♫</div><h2>${tie(lobby)?"Deine Stechrunde":"Nächste Runde"}</h2><p>Gleich geht’s weiter.</p></div>`;
    if(displayStage(q)==="reveal"){
      const a=q.summary.answers[id],points=a?.points||0;
      const subtitle=q.mode==="nearest"?(a?.value===null?"Keine Schätzung abgegeben":`Deine Schätzung: ${a.value} · ${a.diff===0?"exakt":a.diff+" Jahre daneben"}`):q.mode==="compare"?(a?.value?"Deine Wahl: Song "+a.value.toUpperCase():"Keine Antwort"):a?.result==="correct"?"Richtig erkannt!":a?.result==="wrong"?"Leider falsch.":a?.result==="timeout"?"Zeit abgelaufen.":"Kein Buzzer-Versuch.";
      return `<div class="mm-personal-result ${points?"good":"bad"}"><div class="mm-personal-points">${points?"+"+points:"0"}<small> ${points===1?"Punkt":"Punkte"}</small></div><h2>${q.mode==="compare"?"Song "+q.summary.correct.toUpperCase()+" ist älter":q.mode==="nearest"?qu.a.year:esc(qu.a[qu.task])}</h2><p>${esc(subtitle)}</p>${q.mode==="compare"?`<div class="mm-phone-songs"><p>A · ${esc(qu.a.artist)} – ${esc(qu.a.title)} (${esc(qu.a.year)})</p><p>B · ${esc(qu.b.artist)} – ${esc(qu.b.title)} (${esc(qu.b.year)})</p></div>`:songLine(qu.a)}</div>`;
    }
    if(q.mode==="nearest"&&s==="guess"){
      if(answered)return `<div class="mm-phone-message"><div class="mm-confirm">✓</div><h2>${esc(q.answers[id])}</h2><p>Deine Schätzung ist gespeichert.</p><small>Warte auf die anderen Spieler.</small></div>`;
      return `<div class="mm-phone-message"><h2>Aus welchem Jahr?</h2><p>Schätze das Erscheinungsjahr.</p><form id="mm-year-form"><label for="mm-year-input">Jahr</label><input id="mm-year-input" name="year" type="text" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" placeholder="z. B. 1995" autocomplete="off" value="${esc(phoneDraft)}" required><button class="mm-button" type="submit">Schätzung abgeben</button></form></div>`;
    }
    if(q.mode==="duel"){
      const locked=q.locked.includes(id),attempt=q.attempts[id];
      if(s==="buzz"){
        return locked?`<div class="mm-phone-message"><h2>${attempt?.result==="timeout"?"Zeit abgelaufen":"Leider falsch"}</h2><p>Die anderen können noch buzzern.</p></div>`:`<div class="mm-phone-message"><h2>Erkennst du den ${esc(taskObject(q))}?</h2>${button("buzz","<span>♫</span><strong>BUZZER</strong>","",false,"mm-buzz-button")}<small>Der schnellste bestätigte Buzzer ist dran.</small></div>`;
      }
      if(s==="duel-answer"){
        if(q.buzzer===id)return `<div class="mm-phone-message mm-choice-message"><h2>${esc(taskLabel(q))} auswählen</h2><small>Du bist am Buzzer.</small><div class="mm-choices">${qu.choices.map((choice,i)=>button("duel",esc(choice),i,false,"mm-choice")).join("")}</div></div>`;
        return `<div class="mm-phone-message"><h2>${esc(name(lobby,q.buzzer))} ist am Buzzer</h2><p>${locked?"Dein Versuch ist vorbei.":"Falls die Antwort falsch ist, kannst du buzzern."}</p></div>`;
      }
    }
    if(q.mode==="compare"&&s==="choose"){
      if(answered)return `<div class="mm-phone-message"><div class="mm-confirm">✓</div><h2>Song ${q.answers[id].toUpperCase()}</h2><p>Deine Wahl ist gespeichert.</p></div>`;
      return `<div class="mm-phone-message"><h2>Welcher Song ist älter?</h2><div class="mm-compare-buttons">${button("compare","<b>A</b><span>Song A</span>","a",false,"mm-answer-a")}${button("compare","<b>B</b><span>Song B</span>","b",false,"mm-answer-b")}</div></div>`;
    }
    return `<div class="mm-phone-message"><div class="mm-phone-disc">${q.mode==="compare"?q.track.toUpperCase():"♫"}</div><h2>${esc(phaseLabel(q))}</h2><p>${s.startsWith("fade")?"Die Auflösung folgt.":s==="gap"?"Gleich hörst du den zweiten Song.":s==="clip-a"||s==="clip-b"?"Hör genau hin.":q.mode==="duel"?"Gleich ist der Buzzer frei.":"Hör auf die Musik."}</p></div>`;
  }
  function renderPhone(lobby){
    if(lobby.status==="finished"){renderPhoneResults(lobby);return;}
    const q=quiz(lobby),id=currentPlayer.id;
    if(!q||!lobby.players.some(p=>p.id===id))return;
    ensurePhoneDesign();
    const draftKey=session(lobby)+"|"+lobby.round_number+"|"+(lobby.game_state.music_attempt||0);
    if(phoneDraftKey!==draftKey){phoneDraftKey=draftKey;phoneDraft="";phoneError="";}
    const sig=JSON.stringify([draftKey,displayStage(q),q.buzzer,q.locked,q.attempts?.[id],q.answers?.[id],q.scores[id],q.summary?.answers?.[id],lobby.game_state.pause,lobby.game_state.phase,lobby.game_state.placement_groups,lobby.game_state.music_problem]);
    let phone=document.querySelector("#mm-phone");
    if(!phone||phoneSignature!==sig){
      phoneSignature=sig;
      const canPause=core.editable(q)&&!isPaused(lobby)&&!lobby.game_state.music_problem;
      app.innerHTML=`<div id="mm-phone" class="hp mm-phone mm-${q.mode}">${phoneHeader(esc(roundLabel(lobby)),tie(lobby)).replace("</header>",`<button type="button" class="hp-pause-button" data-mm-action="pause" aria-label="Spiel pausieren" ${canPause?"":"disabled"}>Ⅱ</button>${musicProblemButton(lobby)}</header>`)}<div class="mm-phone-top"><span>${esc(core.MODES[q.mode].label)}</span><strong>${q.scores[id]||0} Pkt.</strong></div><div class="mm-phone-timer" data-mm-progress><i></i><b data-mm-time>00</b></div><main class="mm-phone-main">${phoneContent(lobby,id)}</main><footer class="mm-phone-footer"><p class="mm-phone-error" hidden></p><p class="mm-connection" hidden>Verbindung wird überprüft …</p>${["guess","choose"].includes(q.stage)?'<small><span data-mm-count>0</span> Antworten</small>':""}</footer>${isPaused(lobby)?`<div class="mm-phone-pause"><div><div class="mm-pause-icon">Ⅱ</div><h2>Spiel pausiert</h2><p>${esc(name(lobby,lobby.game_state.pause.by))} hat pausiert.</p>${mayResume(lobby,currentPlayer)?button("resume","Spiel fortsetzen"):""}</div></div>`:""}${musicProblemMarkup(lobby)}</div>`;
      phone=document.querySelector("#mm-phone");
      bindMusicProblemEvents(phone);
      phone.querySelectorAll("[data-mm-action]").forEach(b=>b.onclick=()=>action(b.dataset.mmAction,b.dataset.mmValue));
      const form=phone.querySelector("#mm-year-form");
      if(form){
        const field=form.querySelector("input");
        field.oninput=()=>{phoneDraft=field.value.replace(/[^0-9]/g,"").slice(0,4);field.value=phoneDraft;};
        form.onsubmit=e=>{e.preventDefault();const year=Number(field.value);if(!/^\d{4}$/.test(field.value)||year<1900||year>2100){phoneError="Bitte ein Jahr von 1900 bis 2100 eingeben.";updatePhoneBusy();return;}void action("year",year);};
      }
    }
    updatePhoneBusy();
    const pauseButton=phone.querySelector('[data-mm-action="pause"]');
    if(pauseButton)pauseButton.disabled=acting||!core.editable(q)||isPaused(lobby)||Boolean(lobby.game_state.music_problem);
    startTick();
  }
  window.MixModesUI={isQuiz,renderBoard,renderPhone};
})();
