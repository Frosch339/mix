/* Music Mix – unabhängige Rundenlogik für die neuen drei Spielmodi. */
(function(root,factory){
  const api=factory();
  if(typeof module==="object"&&module.exports)module.exports=api;
  if(root)root.MixModesCore=api;
})(typeof window==="object"?window:null,()=>{
  "use strict";
  const MODES={
    nearest:{label:"Wer liegt am nächsten?",hint:"Alle schätzen das Erscheinungsjahr. Am nächsten: 1 Punkt, exakt: 2 Punkte."},
    duel:{label:"Musikduell",hint:"Buzzern, Titel oder Interpret erkennen. Ein Versuch pro Spieler und Song."},
    compare:{label:"Songvergleich",hint:"Zwei Songs anhören. Welcher erschien zuerst?"}
  };
  const MS={intro:3500,prepare:3000,guess:24000,buzz:24000,duelAnswer:9000,clip:14000,fade:1700,gap:2700,choose:16000,reveal:5400,interlude:1500};
  const known=mode=>Object.prototype.hasOwnProperty.call(MODES,mode);
  const own=(obj,key)=>Object.prototype.hasOwnProperty.call(obj||{},key);
  const songKey=s=>String(s?.spotifyId||s?.id||"");
  const valid=s=>s&&typeof s.artist==="string"&&s.artist.trim()&&typeof s.title==="string"&&s.title.trim()&&Number.isInteger(Number(s.year))&&/^[A-Za-z0-9]{22}$/.test(String(s.spotifyId||""));
  function pool(songs){
    const seen=new Set();
    return (songs||[]).filter(s=>{if(!valid(s)||seen.has(songKey(s)))return false;seen.add(songKey(s));return true;});
  }
  function shuffle(arr,random=Math.random){const result=[...arr];for(let i=result.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[result[i],result[j]]=[result[j],result[i]];}return result;}
  // Über mehrere Spiele: die letzten 500 gezogenen Titel merken. Pop() zieht
  // zuerst zufällig aus frischen Titeln, die ältesten bekannten erst als Reserve.
  const RECENT_SONG_LIMIT=500;
  const historyKey=s=>String(s?.spotifyId||s?.id||"");
  function recentHistory(history,songs=[]){
    const keys=new Set();
    for(const key of Array.isArray(history)?history:[]){
      if(typeof key!=="string"||!key||key.length>128)continue;
      keys.delete(key);keys.add(key);
    }
    for(const song of songs){
      const key=historyKey(song);if(!key||key.length>128)continue;
      keys.delete(key);keys.add(key);
    }
    return [...keys].slice(-RECENT_SONG_LIMIT);
  }
  function variedDeck(songs,history=[],random=Math.random){
    const recent=recentHistory(history), order=new Map(recent.map((key,i)=>[key,i]));
    const seen=new Set(),fresh=[],reserve=[];
    for(const song of songs||[]){
      const key=historyKey(song);
      if(!key||seen.has(key))continue;
      seen.add(key);
      (order.has(key)?reserve:fresh).push(song);
    }
    // Nur bei erschöpftem frischem Vorrat wiederholen; die zuletzt gespielten
    // bleiben am weitesten unten im Stapel.
    reserve.sort((a,b)=>order.get(historyKey(b))-order.get(historyKey(a)));
    return [...reserve,...shuffle(fresh,random)];
  }
  const phase=(q,stage,duration,now)=>({...q,stage,since:now,endsAt:now+duration});
  const playCard=(song,playerId)=>({song,player_id:playerId,position:null,revealed:false,correct:null});
  const silentCard=card=>({...card,revealed:true});
  const sameTurn=(lobby,expected)=>String(lobby.game_state?.round_session)===String(expected.session)&&lobby.round_number===expected.round;
  const signature=lobby=>({session:lobby.game_state?.round_session,round:lobby.round_number});
  function question(mode,deck,round,random){
    if(!deck.length)throw Error("Keine weiteren Songs vorhanden.");
    const a=deck.pop();
    const base={a,b:null,task:null,choices:[],correctIndex:null};
    if(mode==="compare"){
      const index=deck.findLastIndex?deck.findLastIndex(s=>Number(s.year)!==Number(a.year)):(()=>{for(let i=deck.length-1;i>=0;i--)if(Number(deck[i].year)!==Number(a.year))return i;return -1;})();
      if(index<0)throw Error("Keine zwei Songs mit unterschiedlichen Jahren verfügbar.");
      base.b=deck.splice(index,1)[0];
    }
    if(mode==="duel"){
      const task=round%2===1?"title":"artist", answer=String(a[task]).trim();
      const normal=s=>String(s).trim().toLocaleLowerCase("de");
      const seen=new Set([normal(answer)]),wrong=[];
      // Plausible Auswahl aus nahe liegenden Jahrzehnten, dann übrige Titel.
      const close=deck.filter(s=>Math.abs(Number(s.year)-Number(a.year))<=15);
      for(const s of [...shuffle(close,random),...shuffle(deck,random)]){
        const value=String(s[task]||"").trim(), key=normal(value);
        if(!value||seen.has(key))continue;
        seen.add(key);wrong.push(value);if(wrong.length===3)break;
      }
      if(wrong.length!==3)throw Error("Zu wenige unterschiedliche Antwortmöglichkeiten.");
      base.task=task;base.choices=shuffle([answer,...wrong],random);base.correctIndex=base.choices.indexOf(answer);
    }
    return base;
  }
  function freshRound(mode,total,scores,deck,round,now,random,stage="prepare"){
    return phase({mode,total,scores,question:question(mode,deck,round,random),answers:{},attempts:{},locked:[],buzzer:null,buzzRemaining:MS.buzz,summary:null,track:"a"},stage,stage==="intro"?MS.intro:MS.prepare,now);
  }
  function create(mode,songs,players,total,playback,session,now=Date.now(),random=Math.random,history=[]){
    if(!known(mode)||![5,10,15,20].includes(total))throw Error("Ungültiger Spielmodus oder Rundenzahl.");
    if(!players?.length)throw Error("Keine Spieler vorhanden.");
    const deck=variedDeck(pool(songs),history,random);
    if(deck.length<total*(mode==="compare"?2:1)+(mode==="duel"?4:0))throw Error("Zu wenige gültige Songs.");
    if(mode==="compare"&&new Set(deck.map(s=>Number(s.year))).size<2)throw Error("Es fehlen unterschiedliche Erscheinungsjahre.");
    const scores=Object.fromEntries(players.map(p=>[p.id,0]));
    const quiz=freshRound(mode,total,scores,deck,1,now,random,"intro");
    return {status:"started",current_player_index:0,round_number:1,timelines:Object.fromEntries(players.map(p=>[p.id,[]])),game_deck:deck,
      current_card:silentCard(playCard(quiz.question.a,players[0].id)),
      game_state:{game_mode:mode,target_cards:total,round_session:session,intro_pending:false,music_playback:playback,phase:"normal",tokens_enabled:false,start_tokens:0,recent_song_keys:recentHistory(history,[quiz.question.a,quiz.question.b]),
        stats:Object.fromEntries(players.map(p=>[p.id,{correct:0,wrong:0,earned:0,skipped:0}])),quiz:{...quiz,rev:0}}};
  }
  function change(lobby,q,extras={},extraState={}){
    return {...extras,game_state:{...lobby.game_state,...extraState,quiz:{...q,rev:(lobby.game_state.quiz.rev||0)+1}}};
  }
  function editable(q){return ["guess","buzz","duel-answer","clip-a","clip-b","choose","reveal"].includes(q.stage);}
  function isPlaying(q){return ["prepare","guess","buzz","duel-answer","clip-a","prepare-b","clip-b","choose","reveal"].includes(q.stage);}
  function fade(q,stage,now){return phase(q,stage,MS.fade,now);}
  function failDuel(q,id,now,why){
    const locked=[...new Set([...q.locked,id])], attempts={...q.attempts,[id]:{...(q.attempts[id]||{}),result:why}};
    return {...q,locked,attempts,buzzer:null};
  }
  function afterDuelMiss(lobby,q,id,now,why){
    q=failDuel(q,id,now,why);
    if(q.locked.length>=lobby.players.length||q.buzzRemaining<1000)
      return resolve(lobby,now,q);
    return change(lobby,phase(q,"buzz",q.buzzRemaining,now));
  }
  function act(lobby,id,action,value,now=Date.now()){
    if(lobby.status!=="started"||!lobby.players.some(p=>p.id===id))return null;
    const state=lobby.game_state,q=state.quiz,paused=state.pause;
    if(!q||!known(q.mode))return null;
    if(action==="pause"){
      if(paused||!editable(q)||now>=q.endsAt)return null;
      return change(lobby,q,{}, {pause:{by:id,active:true,remaining:Math.max(0,q.endsAt-now),at:now}});
    }
    if(action==="resume"){
      if(!paused||!(paused.by===id||lobby.players.some(p=>p.id===id&&p.isHost)))return null;
      const patch=change(lobby,phase(q,q.stage,Math.max(250,paused.remaining||0),now));
      delete patch.game_state.pause;return patch;
    }
    if(paused)return null;
    // Der Spielstand ist maßgeblich; die Spielzentrale schließt die Runde zu ihrem Termin.
    // Einzelne Geräteuhren werden nicht für die Reihenfolge der Buzzer genutzt.
    if(action==="year"&&q.mode==="nearest"&&q.stage==="guess"&&!own(q.answers,id)){
      const answer=Number(value);
      if(!Number.isInteger(answer)||answer<1900||answer>2100)return null;
      return change(lobby,{...q,answers:{...q.answers,[id]:answer}});
    }
    if(action==="compare"&&q.mode==="compare"&&q.stage==="choose"&&!own(q.answers,id)&&["a","b"].includes(value)){
      return change(lobby,{...q,answers:{...q.answers,[id]:value}});
    }
    if(action==="buzz"&&q.mode==="duel"&&q.stage==="buzz"&&!q.locked.includes(id)){
      const remaining=Math.max(0,Math.min(q.buzzRemaining, q.endsAt-now));
      const next=phase({...q,buzzer:id,buzzRemaining:remaining,attempts:{...q.attempts,[id]:{result:"pending"}}},"duel-answer",MS.duelAnswer,now);
      return change(lobby,next);
    }
    if(action==="duel"&&q.mode==="duel"&&q.stage==="duel-answer"&&q.buzzer===id&&!q.locked.includes(id)){
      const index=Number(value);if(!Number.isInteger(index)||index<0||index>=q.question.choices.length)return null;
      const right=index===q.question.correctIndex;
      const answered={...q,answers:{...q.answers,[id]:index}};
      if(right){
        const next={...answered,attempts:{...q.attempts,[id]:{result:"correct",choice:index}},buzzer:null};
        return resolve(lobby,now,next);
      }
      return afterDuelMiss(lobby,{...answered,attempts:{...q.attempts,[id]:{choice:index}}},id,now,"wrong");
    }
    return null;
  }
  function resolve(lobby,now,q=lobby.game_state.quiz){
    const qu=q.question,ids=lobby.players.map(p=>p.id);
    let summary={answers:{},winners:[],correct:q.mode==="compare"?(Number(qu.a.year)<Number(qu.b.year)?"a":"b"):q.mode==="nearest"?Number(qu.a.year):qu.correctIndex};
    if(q.mode==="nearest"){
      for(const id of ids){const val=q.answers[id];summary.answers[id]=own(q.answers,id)?{value:val,diff:Math.abs(val-summary.correct),points:0}: {value:null,diff:null,points:0};}
      const diffs=Object.values(summary.answers).filter(a=>a.diff!==null).map(a=>a.diff), min=diffs.length?Math.min(...diffs):null;
      for(const id of ids){const item=summary.answers[id];if(min!==null&&item.diff===min){item.points=item.diff===0?2:1;summary.winners.push(id);}}
    }else if(q.mode==="duel"){
      for(const id of ids){const attempt=q.attempts[id];const right=attempt?.result==="correct";summary.answers[id]={value:own(q.answers,id)?q.answers[id]:null,result:attempt?.result||"none",points:right?1:0};if(right)summary.winners.push(id);}
    }else{
      for(const id of ids){const val=q.answers[id]??null,right=val===summary.correct;summary.answers[id]={value:val,points:right?1:0};if(right)summary.winners.push(id);}
    }
    const scores={...q.scores},stats={...lobby.game_state.stats};
    for(const id of ids){
      const answer=summary.answers[id];scores[id]=(Number(scores[id])||0)+answer.points;
      const played=q.mode==="duel"?answer.result!=="none":answer.value!==null;
      const stat={...stats[id]};if(played){const key=answer.points?"correct":"wrong";stat[key]=(Number(stat[key])||0)+1;}stats[id]=stat;
    }
    // Die Auflösung ist sichtbar, während die Spotify-Wiedergabe unverändert weiterläuft.
    // current_card.revealed wird erst beim späteren Ausblenden gesetzt (Audio-Signal).
    return change(lobby,phase({...q,summary,scores},"reveal",MS.reveal,now),{},{stats});
  }
  function due(lobby,now=Date.now()){
    if(lobby.status!=="started"||lobby.game_state?.pause)return false;
    const q=lobby.game_state?.quiz;if(!q)return false;
    return now>=q.endsAt||(["guess","choose"].includes(q.stage)&&lobby.players.every(p=>own(q.answers,p.id)));
  }
  function advance(lobby,now=Date.now(),random=Math.random){
    if(!due(lobby,now))return null;
    const q=lobby.game_state.quiz,player=lobby.players[0].id;
    switch(q.stage){
      case "intro":return change(lobby,phase(q,"prepare",MS.prepare,now),{current_card:playCard(q.question.a,player)});
      case "prepare":return change(lobby,phase(q,q.mode==="nearest"?"guess":q.mode==="duel"?"buzz":"clip-a",q.mode==="nearest"?MS.guess:q.mode==="duel"?MS.buzz:MS.clip,now));
      case "guess":case "buzz":return resolve(lobby,now);
      case "duel-answer":return afterDuelMiss(lobby,q,q.buzzer,now,"timeout");
      case "clip-a":return change(lobby,fade(q,"fade-a",now),{current_card:silentCard(lobby.current_card)});
      case "fade-a":return change(lobby,phase(q,"gap",MS.gap,now));
      case "gap":return change(lobby,phase({...q,track:"b"},"prepare-b",MS.prepare,now),{current_card:playCard(q.question.b,player)});
      case "prepare-b":return change(lobby,phase(q,"clip-b",MS.clip,now));
      case "clip-b":return change(lobby,phase(q,"choose",MS.choose,now));
      case "fade-b":return change(lobby,phase(q,"choose",MS.choose,now));
      case "choose":case "fade-result":return resolve(lobby,now);
      case "reveal":return change(lobby,fade(q,"reveal-fade",now),{current_card:silentCard(lobby.current_card)});
      case "reveal-fade":{
        if(lobby.round_number>=q.total){
          const ranking=lobby.players.map(p=>({player_id:p.id,name:p.name,cards:q.scores[p.id]||0})).sort((a,b)=>b.cards-a.cards);
          return change(lobby,phase(q,"finished",0,now),{status:"finished",current_card:null},{phase:"finished",ranking,winners:ranking.filter(r=>r.cards===ranking[0].cards).map(p=>p.player_id)});
        }
        return change(lobby,phase(q,"interlude",MS.interlude,now));
      }
      case "interlude":{
        const deck=[...lobby.game_deck], round=lobby.round_number+1;
        const next=freshRound(q.mode,q.total,q.scores,deck,round,now,random);
        return change(lobby,next,{round_number:round,game_deck:deck,current_card:playCard(next.question.a,player)},{recent_song_keys:recentHistory(lobby.game_state.recent_song_keys,[next.question.a,next.question.b])});
      }
      default:return null;
    }
  }
  function count(q){return Object.keys(q.answers||{}).length;}
  return {MODES,MS,known,pool,recentHistory,variedDeck,create,act,due,advance,editable,isPlaying,signature,sameTurn,count,own};
});
