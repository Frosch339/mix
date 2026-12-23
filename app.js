// ==========================================
// MUSIC MIX – SPIELVERBINDUNG
// ==========================================

const SUPABASE_URL = "https://emxuwtoysqizvazvylyb.supabase.co";
const SUPABASE_KEY = "sb_publishable__9lNBaOjKcmpIPbwX9Kr9Q_WNeyoWGo";

const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const app = document.querySelector("#app");

let currentChannel = null;
let currentLobby = null;
let currentPlayer = null;
let currentView = "home";
let selectedCard = false;
const AUTO_NEXT_TURN_DELAY = 500;
// 2.7 s Hologramm; die 820 ms Kartenanimation überlappt den Zeitstrahlwechsel.
const TURN_CENTER_ENTRY_DELAY = 900;
const RESULTS_MIN_MS = 10000;
let resultsTimer = null;
let resultsResetBusy = false;
let resultChoiceBusy = false;

// ==========================================
// SPIELMODI – ERWEITERBAR FÜR SPÄTERE SONGPAKETE
// ==========================================
// Weitere Modi hier ergänzen. Jeder Modus liefert seinen eigenen Songpool.
// Die normale Zeitstrahl- und Stechrundenlogik bleibt davon unabhängig.
const DEFAULT_GAME_MODE = "classic";
const GAME_MODES = Object.freeze({
  classic: Object.freeze({
    label: "Klassisch – alle Songs",
    getSongs: songs => songs
  }),
  ...Object.fromEntries(Object.entries(window.MixModesCore.MODES).map(([id,m])=>[id,{label:m.label,getSongs:window.MixModesCore.pool}]))
});

function isKnownGameMode(mode) {
  return typeof mode === "string" && Object.prototype.hasOwnProperty.call(GAME_MODES, mode);
}

function getLobbyGameMode(lobby) {
  const mode = lobby?.game_state?.game_mode;
  return isKnownGameMode(mode) ? mode : DEFAULT_GAME_MODE;
}

function getGameModeSongs(mode, songs) {
  if (!isKnownGameMode(mode)) throw new Error("Unbekannter Spielmodus.");
  if (!Array.isArray(songs)) throw new Error("Die Songliste konnte nicht richtig geladen werden.");
  const pool = GAME_MODES[mode].getSongs(songs);
  if (!Array.isArray(pool)) throw new Error("Der Songpool konnte nicht geladen werden.");
  return pool;
}


// ==========================================
// HILFSFUNKTIONEN
// ==========================================

function createId() {
  if (crypto.randomUUID) return crypto.randomUUID();

  return "player-" + Date.now() + "-" +
    Math.random().toString(16).slice(2);
}

function getPlayerId() {
  let id = localStorage.getItem("hitster-player-id");

  if (!id) {
    id = createId();
    localStorage.setItem("hitster-player-id", id);
  }

  return id;
}

// Privater Wiederherstellungscode bleibt auf dem Smartphone, niemals in der Lobby.
const PROFILE_CODE_KEY = 'hitster-profile-code-v1';
const PROFILE_NAME_KEY = 'hitster-profile-name-v1';
function profileCode(){return localStorage.getItem(PROFILE_CODE_KEY)||'';}
function normalizeProfileCode(value){return String(value||'').trim().toLowerCase().replace(/[\s-]/g,'');}
function newProfileCode(){return Array.from(crypto.getRandomValues(new Uint8Array(24)),b=>b.toString(16).padStart(2,'0')).join('');}
async function profileRPC(code, create=false){
  const {data,error}=await db.rpc('hitster_profile',{p_code:code,p_player_id:create?getPlayerId():null,p_create:create});
  if(error)throw new Error(error.message);
  if(!data?.id||!data?.player_id)throw new Error('Profil konnte nicht geladen werden.');
  return data;
}
async function ensureProfile(){
  let code=profileCode();
  if(!code){code=newProfileCode();localStorage.setItem(PROFILE_CODE_KEY,code);}
  const profile=await profileRPC(code,true);
  localStorage.setItem('hitster-player-id',profile.player_id);
  return profile;
}
function statsFor(lobby,id){return {correct:0,wrong:0,earned:0,skipped:0,...(lobby.game_state?.stats?.[id]||{})};}
function bumpStat(state,id,key){const old=state.stats?.[id]||{};state.stats={...state.stats,[id]:{...old,[key]:(Number(old[key])||0)+1}};}
function statTiles(s,overall=false,quizMode=false){
  const c=Number(s.correct)||0,w=Number(s.wrong)||0;
  const values=[...(overall?[[s.games||0,'Spiele'],[s.wins||0,'Siege']]:[]),[c+w?Math.round(c/(c+w)*100)+' %':'–','Trefferquote'],[c,overall||quizMode?'Richtige Antworten':'Richtig eingeordnet'],[w,overall||quizMode?'Falsche Antworten':'Falsch eingeordnet'],...(quizMode?[]:[[s.earned||0,'Tokens verdient'],[s.skipped||0,'Songs übersprungen']])];
  return `<div class="hp-stat-grid">${values.map(([v,label])=>`<div><strong>${escapeHtml(v)}</strong><small>${escapeHtml(label)}</small></div>`).join('')}</div>`;
}
function profilePanel(){return `<details class="hp-panel hp-profile"><summary>Mein Profil &amp; Gesamtstatistik</summary><div data-profile-total class="hp-note">Öffnen, um die Gesamtstatistik zu laden.</div><button type="button" class="hp-secondary" data-profile-code>Wiederherstellungscode anzeigen</button><div data-profile-secret hidden><p class="hp-note">Privat aufbewahren. Wer diesen Code kennt, kann dein Profil wiederherstellen.</p><input readonly aria-label="Wiederherstellungscode" data-profile-value><button type="button" class="hp-secondary" data-profile-copy>Code kopieren</button></div></details>`;}
function bindProfilePanel(root){
  const panel=root.querySelector('.hp-profile');if(!panel)return;
  const total=panel.querySelector('[data-profile-total]');
  async function refresh(){try{const code=profileCode();if(!code){total.textContent='Noch kein Profil. Beim nächsten Beitritt wird eines erstellt.';return;}const p=await profileRPC(code);if(panel.isConnected)total.innerHTML=statTiles(p.totals||{},true);}catch(e){if(panel.isConnected)total.textContent='Gesamtstatistik nicht verfügbar: '+e.message;}}
  panel.addEventListener('toggle',()=>{if(panel.open)refresh();});
  panel.querySelector('[data-profile-code]').onclick=()=>{const secret=panel.querySelector('[data-profile-secret]');secret.hidden=!secret.hidden;panel.querySelector('[data-profile-value]').value=profileCode().match(/.{1,6}/g)?.join('-')||'';};
  panel.querySelector('[data-profile-copy]').onclick=async()=>{const field=panel.querySelector('[data-profile-value]');try{await navigator.clipboard.writeText(field.value);panel.querySelector('[data-profile-copy]').textContent='Kopiert ✓';}catch{field.focus();field.select();}};
}
function bindJoinProfile(code){
  const input=app.querySelector('#player-name');input.value=localStorage.getItem(PROFILE_NAME_KEY)||'';
  app.querySelector('#restore-profile').onclick=async()=>{
    const field=app.querySelector('#restore-code'), msg=app.querySelector('#restore-message'), btn=app.querySelector('#restore-profile');
    const secret=normalizeProfileCode(field.value);if(!/^[a-f0-9]{48}$/.test(secret)){msg.textContent='Bitte den vollständigen Wiederherstellungscode eingeben.';return;}
    if(profileCode()&&profileCode()!==secret&&!confirm('Das auf diesem Browser gespeicherte Profil ersetzen? Sichere vorher seinen Wiederherstellungscode.'))return;
    btn.disabled=true;try{const p=await profileRPC(secret);localStorage.setItem(PROFILE_CODE_KEY,secret);localStorage.setItem('hitster-player-id',p.player_id);localStorage.setItem(PROFILE_NAME_KEY,p.name||'');field.value='';await openJoinLink(code);const note=app.querySelector('#lobby-message');if(note)note.textContent='Profil wiederhergestellt ✓';}catch(e){msg.textContent=e.message;}finally{btn.disabled=false;}
  };
}

function createGameCode() {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

function escapeHtml(text) {
  return String(text ?? "").replace(/[&<>"']/g, character => {
    const entities = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#039;"
    };

    return entities[character];
  });
}


// ==========================================
// HITSTER – KARTENRÜCKSEITE
// ==========================================


function renderCardBackDesign(song) {
  const qrContent = song?.spotifyId
    ? `https://open.spotify.com/track/${song.spotifyId}`
    : "MUSIC MIX";

  return `
    <div class="hitster-card-rings">

      <div class="ring ring1"></div>
      <div class="ring ring2"></div>
      <div class="ring ring3"></div>
      <div class="ring ring4"></div>

      <div class="open-ring open1"></div>
      <div class="open-ring open2"></div>
      <div class="open-ring open3"></div>

      <div
        class="hitster-card-qr"
        data-qr-url="${escapeHtml(qrContent)}"
      ></div>

    </div>
  `;
}


// Die Historie gehört zur Lobby (auch bei Wechsel des Spielleiters).
// Die Spielzentrale speichert eine Kopie für eine später neu erstellte Lobby.
const RECENT_SONG_STORAGE="music-mix-recent-songs-v1";
const MUSIC_PROBLEM_STORAGE="music-mix-music-problems-v1";
function localMusicProblems(){
  try{const items=JSON.parse(localStorage.getItem(MUSIC_PROBLEM_STORAGE)||"[]");return Array.isArray(items)?items.slice(-100):[];}catch(_){return [];}
}
function musicProblemLog(lobby){return Array.isArray(lobby?.game_state?.music_problem_log)?lobby.game_state.music_problem_log.slice(-100):[];}
function rememberMusicProblems(lobby){
  try{
    const merged=new Map([...localMusicProblems(),...musicProblemLog(lobby)].map(e=>[JSON.stringify([e.session,e.round,e.at,e.action,e.spotifyId]),e]));
    const value=JSON.stringify([...merged.values()].sort((a,b)=>a.at-b.at).slice(-100));
    if(localStorage.getItem(MUSIC_PROBLEM_STORAGE)!==value)localStorage.setItem(MUSIC_PROBLEM_STORAGE,value);
  }catch(_){}
}
function getRecentSongs(lobby){
  return window.MixModesCore.recentHistory(lobby?.game_state?.recent_song_keys);
}
function localRecentSongs(){
  try{return window.MixModesCore.recentHistory(JSON.parse(localStorage.getItem(RECENT_SONG_STORAGE)||"[]"));}
  catch(_){return [];}
}
function rememberLobbySongHistory(lobby){
  if(currentPlayer||!["host-lobby","tablet-game"].includes(currentView)||
    !Array.isArray(lobby?.game_state?.recent_song_keys))return;
  try{
    rememberMusicProblems(lobby);
    const value=JSON.stringify(getRecentSongs(lobby));
    if(localStorage.getItem(RECENT_SONG_STORAGE)!==value)localStorage.setItem(RECENT_SONG_STORAGE,value);
  }catch(_){/* Privater Browser/fehlender Speicher: die Lobby-Historie bleibt erhalten. */}
}

// Ein gestartetes klassisches Spiel besitzt pro Spieler mindestens die Startkarte.
// Ein fehlendes/abgeschnittenes Feld ist kein leerer Zeitstrahl und darf nicht als
// solcher dargestellt oder für die Auswertung einer Karte benutzt werden.
function classicTimelineComplete(lobby) {
  if(lobby?.status!=="started" || lobby.game_state?.quiz)return true;
  if(!lobby.game_state || typeof lobby.game_state!=="object" ||
     !Array.isArray(lobby.players) || !lobby.players.length ||
     !lobby.timelines || typeof lobby.timelines!=="object" ||
     !lobby.current_card?.song ||
     !Number.isInteger(lobby.current_player_index) ||
     !lobby.players[lobby.current_player_index] ||
     !Number.isInteger(lobby.round_number))return false;
  return lobby.players.every(p=>Array.isArray(lobby.timelines[p.id]) &&
    lobby.timelines[p.id].length>0 &&
    lobby.timelines[p.id].every(song=>song && Number.isFinite(Number(song.year)) &&
      typeof song.artist==="string" && typeof song.title==="string"));
}
let lobbyRefresh=null,lobbyRefreshTimer=null,lobbyRefreshWake=null;
function classicPhoneInGame(){
  return currentView==="phone-game" && Boolean(currentPlayer) &&
    !currentLobby?.game_state?.quiz;
}
function lobbySyncKey(lobby){
  return JSON.stringify([lobby?.id,lobby?.code,lobby?.status,lobby?.players,
    lobby?.timelines,lobby?.current_card,lobby?.game_state,lobby?.current_player_index,
    lobby?.round_number]);
}
function connectionNotice(message=""){
  let el=document.getElementById("music-mix-connection-notice");
  if(!message){el?.remove();return;}
  if(!el){
    el=document.createElement("div");el.id="music-mix-connection-notice";
    el.setAttribute("role","status");
    el.style.cssText="position:fixed;z-index:10001;left:50%;bottom:max(9px,env(safe-area-inset-bottom));transform:translateX(-50%);max-width:90vw;padding:8px 13px;border:1px solid #d5a17699;border-radius:9px;background:#231b16f5;color:#ffe1bf;box-shadow:0 4px 18px #0007;font:12px/1.35 Arial,sans-serif;text-align:center;pointer-events:none";
    document.body.appendChild(el);
  }
  if(el.textContent!==message)el.textContent=message;
}
function stopRealtime() {
  clearInterval(lobbyRefreshTimer);lobbyRefreshTimer=null;lobbyRefresh=null;
  connectionNotice();
  if(lobbyRefreshWake){
    document.removeEventListener("visibilitychange",lobbyRefreshWake);
    window.removeEventListener("focus",lobbyRefreshWake);
    window.removeEventListener("online",lobbyRefreshWake);lobbyRefreshWake=null;
  }
  if (currentChannel) {
    const channel=currentChannel;
    currentChannel=null;
    db.removeChannel(channel);
  }
}

async function loadLobby(code) {
  const { data, error } = await db
    .from("game_lobbies")
    .select("*")
    .eq("code", code)
    .single();

  if (error) throw error;
  currentLobby = data;
  rememberLobbySongHistory(data);
  return data;
}

function subscribeToLobby(code) {
  stopRealtime();
  const views=["host-lobby","phone-lobby","tablet-game","phone-game"];
  let updatesSeen=0,reading=false,queuedFull=false,queued=false,repairPending=false;
  let lastApplied=lobbySyncKey(currentLobby),lastReadAt=0,failedReads=0,liveLost=false;
  const applicable=()=>currentChannel===channel && views.includes(currentView);
  const gameView=()=>["tablet-game","phone-game"].includes(currentView);
  const busy=()=>phoneActionBusy||resultChoiceBusy||resultsResetBusy;
  const incomplete=data=>!data || !["waiting","started","finished"].includes(data.status) ||
    !Array.isArray(data.players) || (data.status==="started" && (
      !data.game_state || typeof data.game_state!=="object" ||
      !classicTimelineComplete(data) ||
      (currentView==="tablet-game" && !Array.isArray(data.game_deck))
    ));
  function accept(data) {
    if(!applicable()||!data)return;
    if(data?.game_state?.quiz && currentLobby?.game_state?.quiz &&
       sameGame(currentLobby,data) && data.game_state.quiz.rev < currentLobby.game_state.quiz.rev)return;
    // Nur Leseabfragen für die Anzeige dürfen den bekannten Songstapel
    // behalten. Jede Aktion/der nächste Zug liest den echten Stapel erneut.
    if(sameGame(currentLobby,data)&&!Array.isArray(data.game_deck)&&Array.isArray(currentLobby?.game_deck))
      data={...data,game_deck:currentLobby.game_deck};
    const key=lobbySyncKey(data),shouldRender=repairPending||key!==lastApplied||key!==lobbySyncKey(currentLobby);
    repairPending=false;
    // Kein erneutes Zeichnen und kein neuer Spotify-Befehl bei gleichen Daten.
    if(!shouldRender)return;
    currentLobby=data;
    handleLobbyUpdate(code,data);
    lastApplied=key;
  }
  async function refresh(full=false) {
    if(!applicable())return;
    if(reading){queued=true;queuedFull=queuedFull||full;return;}
    reading=true;lastReadAt=Date.now();
    const seen=updatesSeen,before=currentLobby;
    // Auch die Spielzentrale erhält nur die für die Darstellung notwendigen
    // Felder. Bei neuem Spiel/fehlendem Stapel wird einmal vollständig geladen.
    const light=!full && gameView() && before?.status==="started" &&
      classicTimelineComplete(before) && Array.isArray(before.game_deck);
    let nextFull=false,timeout=null,controller=null;
    try{
      let req=db.from("game_lobbies")
        .select(light?"id,code,status,players,timelines,current_card,game_state,current_player_index,round_number":"*")
        .eq("code",code);
      if(typeof AbortController==="function"&&typeof req.abortSignal==="function"){
        controller=new AbortController();req=req.abortSignal(controller.signal);
        timeout=setTimeout(()=>controller.abort(),9000);
      }
      const {data,error}=await req.single();
      if(error)throw error;
      if(!applicable())return;
      // Eine inzwischen eingetroffene Nachricht oder eine lokale Aktion hat
      // Vorrang. Kurz danach nochmal frisch lesen, statt alte Daten anzuwenden.
      if(updatesSeen!==seen||currentLobby!==before){queued=true;return;}
      if(light && (!sameGame(before,data)||data.status!=="started"||
         Boolean(before.game_state?.quiz)!==Boolean(data.game_state?.quiz))){
        nextFull=true;return;
      }
      const latest=light?{...before,...data}:data;
      if(incomplete(latest)){
        repairPending=true;
        if(classicPhoneInGame())showPhoneTimelineSync("Deine Karten werden erneut geladen …");
        else if(gameView())connectionNotice("Spielstand wird erneut geladen …");
        return;
      }
      failedReads=0;
      accept(latest);
      if(applicable())connectionNotice(liveLost?"Live-Verbindung unterbrochen · automatischer Abgleich aktiv":"");
    }catch(error){
      if(!applicable())return;
      repairPending=true;failedReads++;
      console.warn("Spielstand konnte nicht synchronisiert werden:",error);
      if(gameView())connectionNotice("Verbindung wird wiederhergestellt …");
      if(classicPhoneInGame()&&!classicTimelineComplete(currentLobby))
        showPhoneTimelineSync("Verbindung unterbrochen. Deine Karten werden erneut geladen.");
    }finally{
      clearTimeout(timeout);reading=false;
      const again=queued||nextFull, useFull=queuedFull||nextFull;
      queued=false;queuedFull=false;
      if(again&&applicable())setTimeout(()=>{if(applicable())void refresh(useFull);},failedReads?1000:130);
    }
  }
  const channel=db
    .channel("game-" + code + "-" + getPlayerId())
    .on("postgres_changes",{
      event:"UPDATE",schema:"public",table:"game_lobbies",filter:"code=eq."+code
    },payload=>{
      if(!applicable())return;
      updatesSeen++;
      const data=payload.new;
      // Bei den zeitkritischen Quizmodi sofort gültige Realtime-Daten
      // verwenden, inklusive der bestehenden monotonen Quiz-Revision.
      if(data?.game_state?.quiz&&currentLobby?.game_state?.quiz&&sameGame(currentLobby,data)&&!incomplete(data)){
        accept(data);return;
      }
      // Beim klassischen Spiel ist Realtime der Auslöser einer kleinen,
      // autoritativen Leseabfrage. Späte oder unvollständige Nachrichten
      // können dadurch keine ältere Kartenposition zurückschreiben.
      if(incomplete(data)){
        repairPending=true;
        void refresh(true);return;
      }
      void refresh(false);
    });
  currentChannel=channel;
  lobbyRefresh=refresh;
  channel.subscribe(status=>{
    if(!applicable())return;
    if(status==="SUBSCRIBED"){
      liveLost=false;connectionNotice();void refresh(true);
    }else if(["CHANNEL_ERROR","TIMED_OUT","CLOSED"].includes(status)){
      liveLost=true;
      if(gameView())connectionNotice("Live-Verbindung unterbrochen · automatischer Abgleich aktiv");
      void refresh(true);
    }
  });
  // Unabhängig vom WebSocket: regelmäßiger Abgleich auf der Spielzentrale,
  // auf den Handys und in der Lobby. Quizmodi behalten ihre schnelle eigene
  // Prüfung im laufenden Spiel; hier zusätzlich Lobby/Ergebnis/Reparatur.
  lobbyRefreshTimer=setInterval(()=>{
    if(!applicable()||reading||busy()||(document.hidden&&currentView!=="tablet-game"))return;
    if(gameView()&&currentLobby?.status==="started"&&currentLobby?.game_state?.quiz&&!repairPending&&!liveLost)return;
    const interval=currentView==="tablet-game"?2500:currentView==="phone-game"?4000:5000;
    const retryDelay=failedReads?Math.min(12000,interval*failedReads):interval;
    if(Date.now()-lastReadAt>=retryDelay)void refresh(repairPending);
  },500);
  lobbyRefreshWake=()=>{
    if(applicable()&&(!document.hidden||currentView==="tablet-game")&&!busy())void refresh(repairPending);
  };
  document.addEventListener("visibilitychange",lobbyRefreshWake);
  window.addEventListener("focus",lobbyRefreshWake);
  window.addEventListener("online",lobbyRefreshWake);
}

// Spotify-Fenster-Fernsteuerung: nur Lobby-Befehle, keine Spotify-Zugangsdaten.
async function sendMusicWindowRequest(code, command) {
  if (currentView !== "phone-lobby" || !currentPlayer?.isHost) throw new Error("Nur der Spielleiter kann das Fenster anfordern.");
  const { data: lobby, error: loadError } = await db.from("game_lobbies")
    .select("*").eq("code", code).single();
  if (loadError) throw loadError;
  if (lobby.status !== "waiting" || !lobby.players?.some(p => p.id === currentPlayer?.id && p.isHost)) {
    throw new Error("Die Lobby ist nicht mehr verfügbar.");
  }
  const { data, error } = await db.from("game_lobbies")
    .update({ game_state: { ...(lobby.game_state || {}), music_window: command } })
    .eq("id", lobby.id).eq("status", "waiting").select("id");
  if (error) throw error;
  if (!data?.length) throw new Error("Die Lobby wurde bereits gestartet.");
}

// Rückmeldungen dürfen nur den noch aktuellen Befehl verändern.
let musicAckQueue = Promise.resolve();
function acknowledgeMusicWindow(code, requestId, status) {
  const action = async () => {
    if (currentView !== "host-lobby" || currentPlayer) return;
    const { data: lobby, error: loadError } = await db.from("game_lobbies")
      .select("*").eq("code", code).single();
    if (loadError) throw loadError;
    const command = lobby.game_state?.music_window;
    if (lobby.status !== "waiting" || command?.request_id !== requestId || !["window", "helper"].includes(command.target || "window") || command.status === status) return;
    const { error } = await db.from("game_lobbies")
      .update({ game_state: { ...lobby.game_state, music_window: { ...command, status } } })
      .eq("id", lobby.id).eq("status", "waiting")
      .eq("game_state->music_window->>request_id", requestId);
    if (error) throw error;
  };
  const result = musicAckQueue.then(action);
  musicAckQueue = result.catch(() => {});
  return result;
}

function handleLobbyUpdate(code, lobby) {
  rememberLobbySongHistory(lobby);
  if (lobby.status === "waiting" && currentView === "tablet-game") {
    clearTimeout(resultsTimer); resultsTimer = null;
    showHostLobby(code);
    return;
  }
  if (lobby.status === "waiting" && currentView === "phone-game" && currentPlayer) {
    const player = (lobby.players || []).find(p => p.id === currentPlayer.id);
    if (!player) { showRemovedPage(); return; }
    currentPlayer = player;
    showJoinedPage(code);
    return;
  }
  if (lobby.status === "started" || lobby.status === "finished") {
    if (currentPlayer) {
      if (currentView !== "phone-game") {
        showPhoneGameScreen(code);
      } else {
        renderPhoneGame();
      }
    } else {
      if (currentView !== "tablet-game") {
        showTabletGameScreen(code);
      } else {
        renderTabletGame();
      }
    }

    return;
  }

  if (currentView === "host-lobby") {
    renderHostLobby(lobby.players || [], lobby.status);
    window.HitsterMusicSettings?.syncWindowLobby(lobby, true);
  }

  if (currentView === "phone-lobby" && currentPlayer) {
    const updatedPlayer = (lobby.players || []).find(
      player => player.id === currentPlayer.id
    );

    if (!updatedPlayer) {
      showRemovedPage();
      return;
    }

    const oldIsHost = currentPlayer.isHost;
    currentPlayer = updatedPlayer;

    if (oldIsHost !== updatedPlayer.isHost) {
      showJoinedPage(code);
    }
    renderPhoneLobbyPlayers(lobby.players || []);
    if (updatedPlayer.isHost) window.HitsterMusicSettings?.syncWindowLobby(lobby, false);
  }
}

function showStartseite() {
  stopRealtime();

  currentPlayer = null;
  currentLobby = null;
  currentView = "home";

  document.body.classList.remove("board-active");
  app.classList.remove("lobby-screen");
  app.classList.remove("game-screen");

  app.innerHTML = `
    <div class="logo">♫</div>
    <p class="untertitel">DAS MUSIKSPIEL</p>
    <h1>Music <span>Mix</span></h1>

    <p class="beschreibung">
      Teste dein Musikwissen und finde heraus, wer die Musikgeschichte am besten kennt.
    </p>

    <button id="create-game">Spiel erstellen</button>

    <p class="hinweis">
      Ein Tablet als Spielzentrale – jeder spielt mit dem eigenen Smartphone.
    </p>
  `;

  document.querySelector("#create-game")
    .addEventListener("click", createGame);
}


// ==========================================
// SPIEL ERSTELLEN
// ==========================================

async function createGame() {
  app.innerHTML = `
    <div class="logo">♫</div>
    <p class="untertitel">SPIEL WIRD ERSTELLT</p>
    <h1>Einen Moment ...</h1>
  `;

  try {
    const code = createGameCode();

    const { data, error } = await db
      .from("game_lobbies")
      .insert({
        code,
        players: [],
        game_state: {recent_song_keys:localRecentSongs(),music_problem_log:localMusicProblems()}
      })
      .select()
      .single();

    if (error) throw error;

    currentLobby = data;

    const url = new URL(location.href);
    url.search = "";
    url.searchParams.set("host", code);
    history.pushState({}, "", url);

    showHostLobby(code);

  } catch (error) {
    console.error(error);
    showError(error.message);
  }
}

function showError(message) {
  app.innerHTML = `
    <h1>Fehler</h1>
    <p class="beschreibung">${escapeHtml(message)}</p>
    <button id="back-home">Zurück</button>
  `;

  document.querySelector("#back-home")
    .addEventListener("click", showStartseite);
}


// ==========================================
// SPIELZENTRALE – VOLLBILD (PC / iPAD)
// ==========================================

// Das HTML-Wurzelelement bleibt auch beim Wechsel von Lobby, Spielfeld
// und Rangliste bestehen. Niemals einen neu gerenderten Spielbereich
// als Vollbildelement verwenden.
let hostFullscreenPending = false;
let hostFullscreenMessage = "";
let hostFullscreenTimer = null;

function isHostFullscreen() {
  return Boolean(document.fullscreenElement ||
    document.webkitFullscreenElement ||
    document.webkitCurrentFullScreenElement || document.webkitIsFullScreen);
}

function refreshHostFullscreenButton() {
  const button = document.querySelector("#host-fullscreen-toggle");
  const status = document.querySelector("#host-fullscreen-status");
  refreshBoardFullscreenButton();
  if (!button || !status) return;

  const root = document.documentElement;
  const request = root.requestFullscreen || root.webkitRequestFullscreen || root.webkitRequestFullScreen;
  const exit = document.exitFullscreen || document.webkitExitFullscreen || document.webkitCancelFullScreen;
  const active = isHostFullscreen();
  button.disabled = hostFullscreenPending || !(active ? exit : request);
  button.textContent = hostFullscreenPending ? "Vollbild wird umgeschaltet …" :
    active ? "Vollbild verlassen" : "Vollbild aktivieren";
  button.setAttribute("aria-pressed", String(active));
  status.textContent = hostFullscreenMessage || (active ? "Vollbild aktiv." : request ?
    "Erst Spotify öffnen und einrichten, dann Vollbild aktivieren." :
    "Dieser Browser bietet keinen Vollbildmodus für Webseiten an.");
}

// Permanenter Vollbildschalter auf der Spielzentrale, unabhaengig vom Board-Rendering.
function refreshBoardFullscreenButton() {
  const button = document.getElementById("board-fullscreen-toggle");
  if (!button) return;
  const root = document.documentElement;
  const active = isHostFullscreen();
  const method = active ? (document.exitFullscreen || document.webkitExitFullscreen || document.webkitCancelFullScreen) :
    (root.requestFullscreen || root.webkitRequestFullscreen || root.webkitRequestFullScreen);
  button.hidden = currentView !== "tablet-game" || Boolean(currentPlayer) || typeof method !== "function";
  button.disabled = hostFullscreenPending;
  button.setAttribute("aria-label", active ? "Vollbild verlassen" : "Vollbild aktivieren");
  button.setAttribute("aria-pressed", String(active));
  button.title = hostFullscreenMessage || (active ? "Vollbild verlassen" : "Vollbild aktivieren");
  const label = button.querySelector("span");
  label.textContent = hostFullscreenPending ? "…" : active ? "Verlassen" : "Vollbild";
  button.classList.toggle("is-fullscreen", active);
  const status = document.getElementById("board-fullscreen-status");
  if (status) { status.textContent = hostFullscreenMessage; status.hidden = !hostFullscreenMessage || button.hidden; }
}
function ensureBoardFullscreenButton() {
  if (!document.getElementById("board-fullscreen-toggle")) {
    const style = document.createElement("style");
    style.textContent = `
      #board-fullscreen-toggle {position:fixed;right:max(8px,env(safe-area-inset-right));bottom:max(7px,env(safe-area-inset-bottom));z-index:10000;width:auto;max-width:none;min-height:36px;margin:0;padding:7px 10px;display:flex;align-items:center;gap:6px;border:1px solid #6b9b9d70;border-radius:8px;color:#e0f6f2;background:#111e2ce8;box-shadow:0 2px 8px #0005;font:600 11px Arial,sans-serif;cursor:pointer}
      .board-pause-overlay{position:absolute;inset:0;z-index:500;display:grid;place-items:center;background:#080e19b8;backdrop-filter:blur(4px);color:#eaf1f7;font-family:Arial,sans-serif;text-align:center}.board-pause-overlay section{max-width:min(440px,86vw);padding:30px;border:1px solid #dc8c59;border-radius:20px;background:#1b2635;box-shadow:0 0 50px #0007}.board-pause-overlay h2{margin:12px 0;font-size:28px}.board-pause-overlay small{display:block;color:#b9c9d7;line-height:1.5}.board-pause-symbol{margin:auto;display:grid;place-items:center;width:68px;height:68px;border:1px solid #dc8c59;border-radius:50%;background:#35272a;color:#ffca9e;font-size:32px}
      #board-fullscreen-toggle.is-fullscreen {opacity:.72}
      #board-fullscreen-toggle:hover,#board-fullscreen-toggle:focus-visible {opacity:1;border-color:#94e7cf}
      #board-fullscreen-toggle[hidden],#board-fullscreen-status[hidden],body:not(.board-active) #board-fullscreen-toggle,body:not(.board-active) #board-fullscreen-status {display:none!important}
      #board-fullscreen-status {position:fixed;z-index:10001;right:9px;bottom:50px;max-width:min(310px,85vw);background:#142333;border:1px solid #6b9b9d;color:#eefafa;font:12px/1.4 Arial;padding:9px;border-radius:8px}
    `;
    document.head.appendChild(style);
  window.HitsterCardQR?.raiseTheme?.();
    const button=document.createElement("button");button.id="board-fullscreen-toggle";button.type="button";
    button.innerHTML='<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6"/></svg><span>Vollbild</span>';
    button.addEventListener("click",toggleHostFullscreen);document.body.appendChild(button);
    const status=document.createElement("div");status.id="board-fullscreen-status";status.setAttribute("role","status");status.hidden=true;document.body.appendChild(status);
  }
  refreshBoardFullscreenButton();
}

function finishHostFullscreenChange(message = "") {
  clearTimeout(hostFullscreenTimer);
  hostFullscreenTimer = null;
  hostFullscreenPending = false;
  hostFullscreenMessage = message;
  refreshHostFullscreenButton();
}

function toggleHostFullscreen() {
  if (!["host-lobby", "tablet-game"].includes(currentView) || currentPlayer || hostFullscreenPending) return;
  const root = document.documentElement;
  const active = isHostFullscreen();
  const method = active ? (document.exitFullscreen || document.webkitExitFullscreen || document.webkitCancelFullScreen) :
    (root.requestFullscreen || root.webkitRequestFullscreen || root.webkitRequestFullScreen);
  if (typeof method !== "function") {
    finishHostFullscreenChange("Vollbild ist in diesem Browser nicht verfügbar.");
    return;
  }
  hostFullscreenPending = true;
  hostFullscreenMessage = "";
  refreshHostFullscreenButton();
  const fail = () => finishHostFullscreenChange("Vollbild konnte nicht umgeschaltet werden. Bitte erneut antippen.");
  hostFullscreenTimer = setTimeout(() => {
    if (isHostFullscreen() !== active) finishHostFullscreenChange();
    else fail();
  }, 2500);
  try {
    // Direkt im Klickhandler aufrufen: Browser verlangen eine Berührung.
    const result = method.call(active ? document : root);
    if (result && typeof result.catch === "function") result.catch(fail);
  } catch (error) {
    console.warn("Vollbild:", error);
    fail();
  }
}

for (const event of ["fullscreenchange", "webkitfullscreenchange"]) {
  document.addEventListener(event, () => finishHostFullscreenChange());
}
for (const event of ["fullscreenerror", "webkitfullscreenerror"]) {
  document.addEventListener(event, () => {
    if (hostFullscreenPending) finishHostFullscreenChange("Der Browser hat die Vollbild-Anforderung abgelehnt.");
  });
}


// ==========================================
// TABLET – LOBBY
// ==========================================

// Separates Lobby-Design; wird nur in der Spielzentrale angewendet.
function ensureHostLobbyDesign() {
  if (document.getElementById("hitster-neon-lobby-style")) return;
  const style = document.createElement("style");
  style.id = "hitster-neon-lobby-style";
  style.textContent = `
/* Neon-Lobby: nur die Spielzentrale, kein Eingriff in Spiel- oder Handyansicht. */
body:has(#app.lobby-screen) {padding:0; background:#0a0d15;}
#app.startseite.lobby-screen {position:relative; isolation:isolate; display:flex; flex-direction:column; width:100%; max-width:none; min-height:100vh; min-height:100dvh; margin:0; padding:clamp(16px,2.4vw,36px); border:0; border-radius:0; box-shadow:none; text-align:left; overflow:hidden; background:radial-gradient(ellipse at 50% 32%,#3e2a24 0%,#171923 38%,#0a0d15 76%); color:#f0f8ff; font-family:'Segoe UI',Arial,sans-serif;}
#app.lobby-screen .hl-scene {position:absolute; inset:0; z-index:-1; pointer-events:none; overflow:hidden;}
#app.lobby-screen .hl-scene::before {content:'';position:absolute;inset:-25%;background:repeating-linear-gradient(117deg,transparent 0 145px,#dc8c5909 146px 147px,transparent 148px 248px);transform:rotate(-6deg);mask-image:linear-gradient(180deg,#000,transparent 88%);}
#app.lobby-screen .hl-poly {position:absolute;inset:0;opacity:.5;animation:hlDrift 13s ease-in-out infinite alternate;}
#app.lobby-screen .hl-poly.a {background:linear-gradient(140deg,#ae704b30,transparent 65%);clip-path:polygon(0 0,45% 0,9% 83%);}
#app.lobby-screen .hl-poly.b {background:linear-gradient(250deg,#a66b4638,transparent 65%);clip-path:polygon(100% 0,66% 0,94% 80%);animation-delay:-5s;}
#app.lobby-screen .hl-poly.c {background:linear-gradient(0deg,#d99b6820,transparent 70%);clip-path:polygon(0 100%,50% 40%,100% 100%);animation-delay:-9s;}
#app.lobby-screen .hl-orbit {position:absolute; width:740px;height:740px;left:50%;top:43%;transform:translate(-50%,-50%);border:1px solid #dc8c5925;border-radius:50%;box-shadow:0 0 0 45px #dc8c5909,0 0 0 95px #dc8c5908,0 0 0 150px #dc8c5905;animation:hlOrbit 9s ease-in-out infinite alternate;}
#app.lobby-screen .hl-gridfloor {position:absolute;left:-30%;right:-30%;bottom:-45%;height:100%;background:linear-gradient(#dc8c5910 1px,transparent 1px),linear-gradient(90deg,#dc8c5910 1px,transparent 1px);background-size:70px 70px;transform:perspective(430px) rotateX(56deg);mask-image:linear-gradient(0deg,#000,transparent 95%);}
#app.lobby-screen .hl-header {display:flex;align-items:center;justify-content:space-between;gap:14px;max-width:1550px;width:100%;margin:0 auto 24px;}
#app.lobby-screen .hl-brand {display:flex;gap:13px;align-items:center;min-width:0;}
#app.lobby-screen .hl-brand-disc {width:52px;height:52px;border:1px solid #dc8c59;border-radius:50%;display:grid;place-items:center;flex:none;color:#ffca9e;background:repeating-radial-gradient(circle,#1b171e 0 3px,#493028 4px 5px,#1b171e 6px 8px);box-shadow:0 0 24px #dc8c5935;font-size:25px;}
#app.lobby-screen .hl-brand small {display:block;letter-spacing:3px;color:#d6a784;font-size:11px;font-weight:800;}
#app.lobby-screen .hl-brand h1 {font-size:clamp(24px,3vw,39px);line-height:1.04;letter-spacing:-1.3px;font-weight:800;margin:3px 0 0;color:#f5fbff;}
#app.lobby-screen .hl-wait {display:flex;align-items:center;gap:9px;color:#c5f8df;font-size:12px;letter-spacing:1.2px;font-weight:700;white-space:nowrap;padding:11px 15px;border:1px solid #dc8c5938;border-radius:99px;background:#10261f9c;}
#app.lobby-screen .hl-dot {display:inline-block;width:8px;height:8px;border-radius:50%;background:#85e6b8;box-shadow:0 0 14px #85e6b8;animation:hlPulse 2.4s ease-in-out infinite;flex:none;}
#app.lobby-screen .lobby-layout {display:grid;grid-template-columns:minmax(246px,.9fr) minmax(210px,1fr) minmax(275px,1.08fr);align-items:stretch;gap:clamp(12px,1.7vw,24px);width:100%;max-width:1550px;margin:auto;}
#app.lobby-screen .hl-panel {position:relative;min-width:0;padding:clamp(14px,1.5vw,25px);background:linear-gradient(155deg,#27242cde,#111722ed 60%);border:1px solid #c8916744;border-radius:22px;box-shadow:0 22px 65px #0005,inset 0 1px 0 #e1fff80a;}
#app.lobby-screen .hl-panel::before {content:'';position:absolute;top:-1px;left:18%;right:18%;height:1px;background:linear-gradient(90deg,transparent,#dc8c59,transparent);box-shadow:0 0 14px #dc8c5970;pointer-events:none;}
#app.lobby-screen .hl-kicker {display:flex;align-items:center;gap:8px;color:#e0ad87;font-weight:800;font-size:10px;letter-spacing:2px;margin:0 0 8px;}
#app.lobby-screen .hl-num {display:grid;place-items:center;width:24px;height:24px;border:1px solid #dc8c594d;border-radius:7px;letter-spacing:0;background:#3b2b26;color:#ffca9e;}
#app.lobby-screen .hl-panel h2 {margin:0 0 8px;font-size:clamp(20px,2vw,27px);line-height:1.15;letter-spacing:-.4px;color:#f0f8ff;}
#app.lobby-screen .hl-copy {font-size:13px;color:#a7bacd;line-height:1.5;margin:0 0 14px;}
#app.lobby-screen .qr-section {text-align:center;display:flex;flex-direction:column;align-items:center;}
#app.lobby-screen .qr-section .hl-kicker {align-self:flex-start;}
#app.lobby-screen .hl-qr-frame {position:relative;padding:11px;border:1px solid #dc8c595c;border-radius:21px;background:#32241f;box-shadow:0 0 36px #dc8c5918;}
#app.lobby-screen .hl-qr-frame::before,#app.lobby-screen .hl-qr-frame::after {content:'';position:absolute;pointer-events:none;width:24px;height:24px;border:2px solid #ffca9e;}
#app.lobby-screen .hl-qr-frame::before {left:-2px;top:-2px;border-right:0;border-bottom:0;border-radius:21px 0 0 0;}
#app.lobby-screen .hl-qr-frame::after {right:-2px;bottom:-2px;border-left:0;border-top:0;border-radius:0 0 21px 0;}
#app.lobby-screen #qrcode {margin:0;padding:9px;width:fit-content;max-width:100%;min-width:0;min-height:0;background:#fff;border-radius:10px;}
#app.lobby-screen #qrcode canvas,#app.lobby-screen #qrcode img {max-width:100%;height:auto;}
#app.lobby-screen .hl-code-label {font-size:10px;letter-spacing:2px;font-weight:800;color:#9eb4c5;margin:18px 0 5px;}
#app.lobby-screen .game-code {font-size:clamp(32px,3.8vw,48px);font-weight:800;letter-spacing:5px;font-variant-numeric:tabular-nums;color:#ffca9e;line-height:1.1;text-shadow:0 0 20px #dc8c5940;}
#app.lobby-screen .hl-fullscreen {margin-top:auto;padding-top:17px;width:100%;}
#app.lobby-screen #host-fullscreen-toggle {margin:0;max-width:none;padding:11px 9px;border:1px solid #dc8c5947;border-radius:10px;color:#f6d8bc;background:#30251f;font-size:13px;}
#app.lobby-screen #host-fullscreen-status {font-size:11px;line-height:1.4;margin:8px 0 0;color:#91a9bc;}
#app.lobby-screen .players-section {display:flex;flex-direction:column;}
#app.lobby-screen .hl-playerhead {display:flex;justify-content:space-between;align-items:center;gap:8px;}
#app.lobby-screen .hl-count {font-size:12px;font-weight:800;padding:6px 9px;color:#ffca9e;border-radius:8px;background:#332620;border:1px solid #dc8c5933;white-space:nowrap;}
#app.lobby-screen .player-list {display:grid;grid-template-columns:minmax(0,1fr);gap:8px;align-content:start;margin:5px 0 12px;}
#app.lobby-screen .player-item {display:flex;justify-content:flex-start;gap:10px;min-width:0;padding:9px 10px;background:linear-gradient(110deg,var(--hl-tint,#3c2923),#171b27 68%);border:1px solid #c8916744;border-radius:12px;min-height:52px;animation:hlJoin .45s cubic-bezier(.15,.7,.2,1) both;}
#app.lobby-screen .hl-avatar {width:34px;height:34px;flex:none;border-radius:10px;display:grid;place-items:center;background:var(--hl-accent,#dc8c59);color:#091725;font-size:16px;font-weight:900;box-shadow:0 0 12px var(--hl-tint);}
#app.lobby-screen .hl-playertext {min-width:0;flex:1;display:grid;gap:2px;}
#app.lobby-screen .hl-name {font-size:15px;line-height:1.15;font-weight:800;overflow-wrap:anywhere;}
#app.lobby-screen .hl-joined {font-size:10px;color:#a3b8c6;letter-spacing:.3px;}
#app.lobby-screen .host-label {flex:none;font-size:9px;padding:5px 6px;border-radius:6px;background:#38291f;color:#ffca9e;border:1px solid #dc8c593c;}
#app.lobby-screen .hl-playerindex {font-size:11px;color:#a9c5d3;font-weight:600;}
#app.lobby-screen .hl-empty {display:grid;justify-items:center;text-align:center;padding:30px 8px;gap:10px;border:1px dashed #c8916744;border-radius:15px;background:#0d192780;color:#a7bacd;font-size:13px;}
#app.lobby-screen .hl-empty strong {color:#eefbf7;font-size:16px;}
#app.lobby-screen .hl-empty-icon {font-size:28px;color:#e8ae81;}
#app.lobby-screen #host-status {margin:auto 0 0;padding-top:12px;border-top:1px solid #e8ae8120;color:#a4b9c9;font-size:12px;line-height:1.5;}
#app.lobby-screen .hl-music {display:flex;flex-direction:column;}
#app.lobby-screen .hl-music-mount {min-width:0;}
#app.lobby-screen .hl-music-mount .hm-panel {margin:8px 0 0;padding:12px;border-radius:13px;background:#10131cbe;border-color:#dc8c5933;}
#app.lobby-screen .hl-music-mount .hm-panel h2 {font-size:16px;margin:0 0 6px;color:#f4dfcc;}
#app.lobby-screen .hl-music-mount .hm-note {margin:7px 0 0;font-size:11px;line-height:1.4;color:#a5bacd;}
#app.lobby-screen .hl-music-mount .hm-feedback {margin:9px 0 0;font-size:12px;line-height:1.4;color:#e4d3c5;}
#app.lobby-screen .hl-music-mount .hm-link {font-size:12px;line-height:1.3;padding:9px 7px;margin:8px 0 0;max-width:none;border-color:#dc8c594b;border-radius:9px;color:#ffca9e;background:#30251f;}
#app.lobby-screen .hl-music-mount [data-web-close] {background:transparent;color:#a5bacd;border-color:#69819c40;}
#app.lobby-screen .hl-music-mount .hm-panel[hidden] {display:none!important;}
#app.lobby-screen .hl-footer {max-width:1550px;width:100%;margin:22px auto 0;display:flex;align-items:center;gap:14px;justify-content:space-between;color:#91aabb;font-size:11px;letter-spacing:.7px;}
#app.lobby-screen .hl-beats {display:flex;gap:4px;align-items:center;height:26px;opacity:.7;}
#app.lobby-screen .hl-beats i {display:block;width:3px;height:19px;border-radius:8px;background:linear-gradient(#ffca9e,#dc8c59);box-shadow:0 0 10px #dc8c5935;transform-origin:center;animation:hlBeat var(--hl-speed,1.8s) ease-in-out infinite alternate;animation-delay:var(--hl-delay,0s);}
@keyframes hlOrbit {to{transform:translate(-50%,-50%) scale(1.09);opacity:.65}}
@keyframes hlBeat {from{transform:scaleY(.25)}to{transform:scaleY(1)}}
@keyframes hlPulse {50%{opacity:.5;box-shadow:0 0 4px #dc8c59}}
@keyframes hlDrift {to{transform:translate(1.6%,-1.2%) scale(1.06);opacity:.85}}
@keyframes hlJoin {from{opacity:0;transform:translateY(8px) scale(.97)}to{opacity:1;transform:none}}
@media(min-width:1450px) {#app.lobby-screen .player-list {grid-template-columns:repeat(2,minmax(0,1fr));}#app.lobby-screen .player-item {flex-wrap:wrap;}#app.lobby-screen .hl-playertext{flex-basis:60%;} }
@media(max-width:850px) {#app.lobby-screen .lobby-layout{grid-template-columns:repeat(2,minmax(0,1fr));}#app.lobby-screen .hl-music{grid-column:1/-1;}#app.lobby-screen .hl-music-mount{display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:10px;} }
@media(max-width:560px) {#app.lobby-screen .lobby-layout{grid-template-columns:minmax(0,1fr);}#app.lobby-screen .hl-music{grid-column:auto;}#app.lobby-screen .hl-header{align-items:flex-start;flex-wrap:wrap;margin-bottom:16px;}#app.lobby-screen .hl-wait{font-size:10px;padding:8px 10px;}#app.lobby-screen .hl-footer{flex-wrap:wrap;}#app.lobby-screen .hl-beats{display:none;} }
@media(max-height:900px) and (min-width:851px) {#app.startseite.lobby-screen{padding:18px 22px;}#app.lobby-screen .hl-header{margin-bottom:16px;}#app.lobby-screen .hl-footer{margin-top:14px;}#app.lobby-screen .hl-panel{padding:15px;}#app.lobby-screen .player-item{min-height:44px;padding:6px 8px;}#app.lobby-screen .hl-avatar{width:30px;height:30px;}#app.lobby-screen .player-list{gap:6px;} }
@media(prefers-reduced-motion:reduce) {#app.lobby-screen .hl-poly,#app.lobby-screen .hl-orbit,#app.lobby-screen .hl-dot,#app.lobby-screen .hl-beats i,#app.lobby-screen .player-item{animation:none!important;} }

/* Black Copper – kompakter Warteraum. Die Installation darf bei Bedarf intern scrollen. */
#app.lobby-screen .hl-gridfloor{display:none}
#app.lobby-screen .hl-orbit{width:min(65vw,740px);height:min(65vw,740px)}
#app.lobby-screen .hl-kicker{display:none}
#app.lobby-screen .hl-panel{border-radius:16px;box-shadow:0 16px 48px #0005,inset 0 1px 0 #ffffff0a}
#app.lobby-screen .hl-panel h2{font-size:clamp(17px,1.8vw,25px)}
#app.lobby-screen .player-list{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;align-content:center;flex:1;margin:7px 0 12px}
#app.lobby-screen .player-item{height:clamp(54px,7.8vh,82px);min-height:0;flex-wrap:nowrap;align-items:center;gap:8px;border-color:color-mix(in srgb,var(--hl-accent,#927966) 58%,transparent);background:linear-gradient(115deg,var(--hl-tint,#31251e),#151923);padding:8px}
#app.lobby-screen .hl-avatar{border-radius:50%;border:1px solid var(--hl-accent);background:#10141e;color:var(--hl-accent);width:clamp(25px,3vw,40px);height:clamp(25px,3vw,40px);box-shadow:none}
#app.lobby-screen .hl-playertext{flex-basis:auto;gap:4px}
#app.lobby-screen .hl-name{font-size:clamp(11px,1.25vw,17px);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#app.lobby-screen .hl-joined{font-size:10px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#app.lobby-screen .hl-free{border:1px dashed #aa8f783d;background:#13151d80;justify-content:center;color:#8f929d;animation:none;font-size:12px}
#app.lobby-screen .hl-code-label{margin-top:12px}
#app.lobby-screen .hl-qr-frame{max-width:100%;padding:7px;border-radius:12px}
#app.lobby-screen #qrcode{padding:7px}
#app.lobby-screen #qrcode img,#app.lobby-screen #qrcode canvas{width:min(220px,19vw,29vh)!important;height:auto!important}
#app.lobby-screen #qrcode img[style*="display: none"],#app.lobby-screen #qrcode canvas[style*="display: none"]{display:none!important}
#app.lobby-screen .hl-settings{border-top:1px solid #c8916740;margin-top:12px;padding-top:10px;display:grid;gap:5px;font-size:12px;color:#c6c2c7}
#app.lobby-screen .hl-settings strong{color:#ffca9e;font-weight:600}
#app.lobby-screen .hl-settings small{font-size:10px;letter-spacing:1.6px;color:#b29c90;font-weight:700}
#app.lobby-screen .hl-music-mount .hm-panel{padding:9px;margin:0 0 6px;border-radius:10px}
#app.lobby-screen .hl-music-mount .hm-panel h2{font-size:15px;margin-bottom:5px}
#app.lobby-screen .hl-music-mount .hm-note{font-size:11px;margin:5px 0;line-height:1.35}
#app.lobby-screen .hl-music-mount .hm-feedback{font-size:11px;margin:6px 0 0;line-height:1.3}
#app.lobby-screen .hl-music-mount .hm-link{font-size:11px;padding:7px 5px;margin:5px 0 0;line-height:1.2}
#app.lobby-screen .hl-music-mount .hl-controls{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
#app.lobby-screen .hl-music-mount .hl-help{font-size:11px;color:#c4ac9a;margin-top:6px}
#app.lobby-screen .hl-music-mount summary{cursor:pointer;color:#ffca9e!important;font-size:11px!important;padding:4px 0!important}
#app.lobby-screen .hl-music-mount [data-audio-install][open]{max-height:min(34vh,280px);overflow:auto;padding-right:4px}
#app.lobby-screen .hl-music-mount .hm-panel [data-audio-status]{color:#c6c2c7}
#app.lobby-screen .hl-music-mount .hm-panel [data-audio-status].hm-error{color:#fca5a5}
@media(min-width:851px) and (min-height:450px){
 #app.startseite.lobby-screen{height:100vh;height:100dvh;min-height:0;padding:clamp(10px,2vh,24px) clamp(12px,2vw,32px)}
 #app.lobby-screen .hl-header{margin-bottom:clamp(8px,2vh,22px);flex:none}
 #app.lobby-screen .lobby-layout{grid-template-columns:minmax(0,.92fr) minmax(0,1.55fr) minmax(0,1.12fr);gap:clamp(8px,1.4vw,20px);min-height:0;flex:1;align-items:stretch;margin:auto}
 #app.lobby-screen .hl-panel{padding:clamp(10px,1.6vh,22px);min-height:0;overflow:auto;scrollbar-width:thin;align-content:center;justify-content:center}
 #app.lobby-screen .hl-footer{flex:none;margin-top:clamp(6px,1.5vh,16px)}
 #app.lobby-screen .hl-fullscreen{padding-top:10px;margin-top:8px}
 #app.lobby-screen .players-section{justify-content:flex-start}
 #app.lobby-screen .hl-music{justify-content:flex-start}
 #app.lobby-screen .hl-copy{font-size:11px;margin-bottom:8px}
 #app.lobby-screen .hl-brand-disc{width:44px;height:44px}
 #app.lobby-screen .hl-brand h1{font-size:clamp(22px,2.4vw,36px)}
 #app.lobby-screen .hl-brand small{font-size:10px}
}
@media(min-width:851px) and (max-height:620px){#app.lobby-screen .player-item{height:43px;padding:5px;gap:5px}#app.lobby-screen .player-list{gap:5px}#app.lobby-screen .hl-settings{margin-top:7px;padding-top:5px;gap:3px}#app.lobby-screen .hl-music-mount .hm-panel{padding:6px}#app.lobby-screen .hl-music-mount .hm-link{padding:5px 3px}#app.lobby-screen .hl-code-label{margin-top:6px}#app.lobby-screen .hl-panel h2{margin-bottom:5px}#app.lobby-screen .hl-footer{font-size:9px}#app.lobby-screen .hl-music-mount .hm-panel>div:has([data-audio-launch]){margin-top:5px!important;padding-top:5px!important;gap:3px!important}#app.lobby-screen .hl-music-mount .hm-feedback{margin-top:4px}#app.lobby-screen .hl-music-mount .hm-panel>div>strong{font-size:12px}}
@media(max-width:850px) {#app.lobby-screen #qrcode img,#app.lobby-screen #qrcode canvas{width:min(220px,32vw)!important}#app.lobby-screen .player-item{height:54px}}

`;
  document.head.appendChild(style);
  window.HitsterCardQR?.raiseTheme?.();
}

async function showHostLobby(code) {
  stopRealtime();
  currentView = "host-lobby";
  document.body.classList.remove("board-active");

  app.classList.add("startseite", "lobby-screen");
  app.classList.remove("game-screen");

  ensureHostLobbyDesign();
  app.innerHTML = `
    <div class="hl-scene" aria-hidden="true"><div class="hl-poly a"></div><div class="hl-poly b"></div><div class="hl-poly c"></div><div class="hl-orbit"></div><div class="hl-gridfloor"></div></div>
    <header class="hl-header">
      <div class="hl-brand"><div class="hl-brand-disc" aria-hidden="true">♫</div><div><small>DAS MUSIKSPIEL</small><h1>Music Mix</h1></div></div>
      <div class="hl-wait"><span class="hl-dot"></span> LOBBY GEÖFFNET</div>
    </header>
    <div class="lobby-layout">
      <section class="qr-section hl-panel">
        <p class="hl-kicker"><span class="hl-num">01</span> BEITRETEN</p>
        <h2>Mitspielen</h2>
        <p class="hl-copy">QR-Code mit dem Smartphone scannen.</p>
        <div class="hl-qr-frame"><div id="qrcode"></div></div>
        <p class="hl-code-label">ODER SPIELCODE EINGEBEN</p>
        <div class="game-code">${escapeHtml(code)}</div>
        <div class="hl-fullscreen">
          <button id="host-fullscreen-toggle" class="secondary" type="button" aria-pressed="false">Vollbild aktivieren</button>
          <p id="host-fullscreen-status" role="status" aria-live="polite">Vollbild wird geprüft …</p>
        </div>
      </section>
      <section class="players-section hl-panel">
        <p class="hl-kicker"><span class="hl-num">02</span> SPIELRUNDE</p>
        <div class="hl-playerhead"><h2>Mitspieler</h2><span class="hl-count" id="hl-player-count">0 Spieler</span></div>
        
        <div id="player-list" class="player-list" aria-live="polite"></div>
        <p id="host-status" role="status">Warte auf Mitspieler …</p>
      </section>
      <section class="hl-music hl-panel">
        <p class="hl-kicker"><span class="hl-num">03</span> MUSIK</p>
        <h2>Soundcheck</h2>
        <p class="hl-copy">Wiedergabeart am Handy des Spielleiters auswählen.</p>
        <div id="hl-music-mount" class="hl-music-mount"></div><div class="hl-settings" id="hl-game-settings"></div>
      </section>
    </div>
    <footer class="hl-footer"><span>DEIN SMARTPHONE IST DEIN CONTROLLER.</span><div class="hl-beats" aria-hidden="true">${Array.from({length:24},(_,i)=>`<i style="--hl-speed:${1.05+(i%7)*.21}s;--hl-delay:-${(i*.31)%2}s"></i>`).join("")}</div><span>SPIELSTART AM HANDY</span></footer>
  `;
  document.querySelector("#host-fullscreen-toggle")
    .addEventListener("click", toggleHostFullscreen);
  hostFullscreenMessage = "";
  refreshHostFullscreenButton();

  const musicWindowContainer = document.querySelector("#hl-music-mount");
  window.HitsterMusicSettings?.mountWindowLobby(
    musicWindowContainer,
    code,
    { ack: (requestId, status) => acknowledgeMusicWindow(code, requestId, status) }
  );
  // Nur sichtbare Hilfetexte kürzen; Musiksteuerung und alle Statusmeldungen bleiben erhalten.
  const pcPanel = musicWindowContainer.querySelector('[aria-label="Spotify Web Player"]');
  if (pcPanel) {
    pcPanel.querySelector("h2").textContent = "PC / Laptop";
    const notes = pcPanel.querySelectorAll(".hm-note");
    if (notes[0]) notes[0].textContent = "Spotify-Fenster am Handy anfordern. Bei einer Blockierung hier öffnen, anmelden und offen lassen.";
    if (notes[1]) notes[1].textContent = "Ton und Anmeldung selbst prüfen. Das Fenster bleibt für weitere Runden erhalten.";
    const help=document.createElement('details');help.className='hl-help';help.innerHTML='<summary>Hinweise zur Musikwiedergabe</summary>';
    notes.forEach(n=>help.append(n));pcPanel.insertBefore(help,pcPanel.querySelector('[data-web-status]'));
    for(const selectors of [['[data-web-open]','[data-web-close]'],['[data-audio-launch]','[data-audio-stop]']]){
      const nodes=selectors.map(sel=>pcPanel.querySelector(sel));if(nodes.some(n=>!n))continue;
      const row=document.createElement('div');row.className='hl-controls';nodes[0].before(row);nodes.forEach(n=>row.append(n));
    }
    const setup=pcPanel.querySelector('[data-audio-install]');if(setup){setup.querySelector('summary').textContent='Audio Helper installieren / aktualisieren';const intro=setup.previousElementSibling;if(intro?.tagName==='P')setup.querySelector('summary').after(intro);}

  }
  const helperPanel = musicWindowContainer.querySelector('[data-helper-link]')?.closest('.hm-panel');
  if (helperPanel) {
    const note = helperPanel.querySelector('.hm-note');
    if (note) note.textContent = "Link gedrückt halten, in neuem Fenster öffnen, Musik-Tab vorbereiten und Spotify laden lassen. Danach zurück zur Lobby.";
  }
  const joinUrl = new URL(location.href);
  joinUrl.search = "";
  joinUrl.searchParams.set("join", code);

  new QRCode(document.querySelector("#qrcode"), {
    text: joinUrl.toString(),
    width: 220,
    height: 220,
    colorDark: "#10131c",
    colorLight: "#ffffff",
    correctLevel: QRCode.CorrectLevel.H
  });

  try {
    const lobby = await loadLobby(code);

    if (lobby.status === "started" || lobby.status === "finished") {
      showTabletGameScreen(code);
      return;
    }

    renderHostLobby(lobby.players || [], lobby.status);
    window.HitsterMusicSettings?.syncWindowLobby(lobby, true);

    subscribeToLobby(code);
  } catch (error) {
    console.error(error);
    showError(error.message);
  }
}

function renderHostLobby(players, status) {
  const list = document.querySelector("#player-list");
  const statusText = document.querySelector("#host-status");
  const count = document.querySelector("#hl-player-count");
  if (!list) return;
  const palette = [["#6df5c3","#194335"],["#b7a3ff","#322b55"],["#ffc17d","#483b2d"],["#7ecaff","#17394e"],["#f39bce","#462c46"],["#f5db88","#423a27"],["#a4e18a","#294337"],["#e8a3ff","#422d49"]];
  // Bei Musik-Statusupdates unveränderte Spielerliste nicht erneut animieren.
  const signature = JSON.stringify(players.map(p => [p.id, p.name, Boolean(p.isHost)]));
  if (list.dataset.signature !== signature) {
    const old = new Map(Array.from(list.querySelectorAll("[data-hl-player]")).map(el => [el.dataset.hlPlayer, el]));
    const fragment = document.createDocumentFragment();
    for(let index=0;index<8;index++){
      const player=players[index];
      if(!player){const free=document.createElement('div');free.className='player-item hl-free';free.textContent='Freier Platz';fragment.append(free);continue;}
      const key=String(player.id??index), existing=old.get(key),item=existing||document.createElement('div');
      item.className='player-item';item.dataset.hlPlayer=key;
      const [accent,tint]=palette[index];item.style.setProperty('--hl-accent',accent);item.style.setProperty('--hl-tint',tint);
      const name=String(player.name||'Spieler');
      item.innerHTML=`<span class="hl-avatar" aria-hidden="true">${escapeHtml(Array.from(name.trim())[0]?.toUpperCase()||'?')}</span><div class="hl-playertext"><span class="hl-name" title="${escapeHtml(name)}">${escapeHtml(name)}</span><span class="hl-joined">${player.isHost?'Spielleiter':'Verbunden'}</span></div>`;
      if(existing)item.style.animation='none';fragment.append(item);
    }
    list.replaceChildren(fragment);
    list.dataset.signature = signature;
  }
  if (count) count.textContent = `${players.length} / 8`;
  const settings=document.getElementById('hl-game-settings');if(settings){const gs=currentLobby?.game_state||{};settings.innerHTML=window.MixModesCore.known(gs.game_mode)?`<small>SPIELEINSTELLUNGEN</small><div>Modus: <strong>${escapeHtml(GAME_MODES[gs.game_mode].label)}</strong></div><div>Runden: <strong>${Number(gs.target_cards)||10}</strong></div>`:`<small>SPIELEINSTELLUNGEN</small><div>Ziel: <strong>${Number(gs.target_cards)||10} Karten</strong></div><div>Tokens: <strong>${gs.tokens_enabled===false?'Aus':'Aktiv · '+Number(gs.start_tokens??2)+' Starttokens'}</strong></div>`;}
  if (statusText) statusText.textContent = players.length ? "Der Spielleiter startet die Runde am Smartphone." : "Sobald Spieler beitreten, erscheinen sie hier.";
}


// ==========================================
// SMARTPHONE – BEITRITT
// ==========================================


// SMARTPHONE – NEON-DESIGN (nur Handy-Ansichten)
const HP_COLORS = ["#73e8ce", "#b6a1ff", "#79b6ff", "#f4a1d9", "#f3ce78"];
function ensurePhoneDesign(){
  if(document.getElementById("hitster-phone-style")) return;
  const style=document.createElement("style"); style.id="hitster-phone-style";
  style.textContent=`
.hp-profile summary{cursor:pointer;font-weight:700;color:#ffca9e}.hp-profile[open] summary{margin-bottom:12px}.hp-profile button{margin-top:9px;width:100%}.hp-profile input{width:100%;margin-top:6px;min-width:0}.hp-stat-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px;margin:9px 0}.hp-stat-grid>div{background:#121c2d;border:1px solid #48546a;border-radius:9px;padding:9px;display:grid;gap:3px}.hp-stat-grid strong{color:#ffca9e;font-size:23px}.hp-stat-grid small{font-size:11px;color:#c1cada}.hp-result .hp-content{overflow-y:auto}.hp-result .hp-foot{display:grid;gap:6px}.hp-result .hp-foot button{margin:0}.hp-result .hp-foot .hp-note{margin:0}
body:has(#app > .hp){margin:0;padding:0;overflow:hidden;background:#0a0c17;}
#app:has(>.hp){position:fixed;inset:0;width:100%;height:100vh;height:100dvh;max-width:none;max-height:none;min-height:0;margin:0;padding:0;border:0;border-radius:0;box-shadow:none;background:#0a0c17;overflow:hidden;text-align:left;}
.hp{--mint:#a9f478;--dim:#aeb8d1;position:relative;isolation:isolate;width:min(100%,480px);height:100%;margin:auto;display:flex;flex-direction:column;overflow:hidden;background:radial-gradient(ellipse at 50% 0%,#292b67,#131932 46%,#101423 85%);color:#f5f5ff;font-family:Arial,Helvetica,sans-serif;}
.hp *{box-sizing:border-box;min-width:0}.hp button{font:inherit;cursor:pointer;max-width:none}.hp button:disabled{opacity:.42;cursor:default}.hp button:focus-visible,.hp select:focus-visible,.hp input:focus-visible{outline:2px solid #afff90;outline-offset:2px}.hp [hidden]{display:none!important}
.hp-ambient{position:absolute;inset:0;z-index:-1;overflow:hidden;pointer-events:none}.hp-ambient i{position:absolute;width:330px;height:340px;clip-path:polygon(0 0,100% 32%,35% 100%);background:linear-gradient(145deg,#7475fa50,#4e33bd08);animation:hpDrift 13s ease-in-out infinite alternate;top:-95px;left:-125px}.hp-ambient i:nth-child(2){left:auto;right:-170px;top:230px;background:linear-gradient(145deg,#21d5b331,#5560ff10);animation-delay:-5s}.hp-ambient i:nth-child(3){top:490px;left:-160px;background:linear-gradient(145deg,#d14af032,#704aff08);animation-delay:-8s}@keyframes hpDrift{to{transform:translate(40px,38px) rotate(13deg)}}
.hp-header{flex:none;padding:max(17px,env(safe-area-inset-top)) 17px 13px;display:flex;align-items:center;justify-content:space-between;gap:8px}.hp-brand{font-weight:900;letter-spacing:.13em;font-size:13px}.hp-brand b{color:#bbf77f}.hp-kicker{font-size:10px;color:var(--mint);letter-spacing:.16em;text-transform:uppercase;font-weight:800}.hp-tag{border:1px solid #59658f;background:#181f37b0;border-radius:99px;padding:7px 10px;font-size:11px;color:#d9e3ff;white-space:nowrap}.hp-tag.gold{border-color:#f5c46b;color:#f9d88d}.hp-content{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;padding:0 16px 16px}.hp-hero{padding:12px 1px 15px}.hp-hero h1{font-size:30px;letter-spacing:-.04em;margin:8px 0 5px;overflow-wrap:anywhere}.hp-hero p,.hp-muted{color:var(--dim);font-size:13px;line-height:1.45;margin:0}.hp-panel{background:linear-gradient(135deg,#242d4bdf,#181e32ed);border:1px solid #47587c;border-radius:17px;padding:14px;margin-bottom:12px}.hp-panel h2,.hp-heading h2{font-size:16px;margin:0}.hp-heading{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:12px}.hp-heading small{font-size:11px;color:#bac6df}.hp-avatars{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px 6px}.hp-person{text-align:center;font-size:11px;line-height:1.35;color:#e1e7fa;overflow-wrap:anywhere;animation:hpJoin .35s both}.hp-avatar{width:37px;height:37px;margin:0 auto 5px;border-radius:12px;display:grid;place-items:center;font-size:16px;font-weight:900;background:linear-gradient(135deg,var(--c),#222b45);border:1px solid var(--c);box-shadow:0 0 15px color-mix(in srgb,var(--c) 22%,transparent)}.hp-person small{display:block;color:#aeb8d1;font-size:10px}@keyframes hpJoin{from{opacity:0;transform:translateY(7px)}to{opacity:1;transform:none}}.hp-fields{display:grid;grid-template-columns:1fr 1fr;gap:10px}.hp-field label{font-size:11px;display:block;margin-bottom:6px;color:#c1cce3}.hp-field select,.hp-field input{width:100%;max-width:none;border:1px solid #556187;background:#10172b;border-radius:10px;padding:12px 9px;color:#fff;font-size:16px;margin:0}.hp-field select{font-size:13px}.hp .hp-action{width:100%;border:0;border-radius:12px;padding:14px 10px;background:linear-gradient(100deg,#a4ef80,#6fe2b2);color:#14261e;font-weight:900;font-size:15px;box-shadow:0 4px 24px #70e7ae20}.hp .hp-secondary{width:100%;border:1px solid #64749a;border-radius:10px;background:#1b263b;padding:10px;color:#dbe5fc;font-size:12px;margin-top:8px}.hp-note{font-size:11px;color:#aeb8d1;margin:10px 0 0;line-height:1.4}.hp-foot{flex:none;z-index:5;padding:12px 16px max(13px,env(safe-area-inset-bottom));background:#11172af5;border-top:1px solid #3c5374;box-shadow:0 -8px 24px #10132370}.hp-foot p{font-size:11px;text-align:center;color:#b4c3df;margin:0 0 8px;overflow-wrap:anywhere}.hp-status{border:1px solid #6be4a578;background:linear-gradient(115deg,#183a3b,#25354b);border-radius:15px;padding:12px;display:flex;align-items:center;gap:10px;margin:2px 0 11px}.hp-status.wait{border-color:#727ca0;background:#252b46}.hp-status.bad{border-color:#ee839b;background:#45283a;animation:hpReveal .55s both}.hp-status.good{animation:hpReveal .55s both;box-shadow:0 0 24px #83f3a43a}@keyframes hpReveal{from{transform:scale(.97);opacity:.7}to{transform:scale(1);opacity:1}}.hp-status h2{font-size:17px;margin:0 0 4px;overflow-wrap:anywhere}.hp-status p{font-size:11px;color:#c3d2e5;margin:0;line-height:1.35;overflow-wrap:anywhere}.hp-disc{width:43px;height:43px;flex:none;border-radius:50%;border:1px solid #93d6c6;background:repeating-radial-gradient(circle,#111d2b 0 3px,#37465f 4px 5px,#141f31 6px 8px);display:grid;place-items:center;color:#a9f478;font-size:20px;box-shadow:0 0 17px #68e4c03d;animation:hpSpin 11s linear infinite}@keyframes hpSpin{to{transform:rotate(360deg)}}.hp-score{display:flex;justify-content:space-between;align-items:baseline;font-size:12px;color:#bbc8e2;margin:13px 0 5px}.hp-score strong{font-size:16px;color:#f3f6ff}.hp-bar{height:5px;background:#38415c;border-radius:10px;overflow:hidden;margin-bottom:9px;flex:none}.hp-bar i{display:block;height:100%;background:linear-gradient(90deg,#61dcbf,#b8f36b);border-radius:10px}.hp-timeline{display:flex;flex-direction:column;gap:0;position:relative;padding-left:9px}.hp-timeline:before{content:'';position:absolute;left:2px;top:14px;bottom:14px;width:2px;background:linear-gradient(#7e86f3,#58deb8);opacity:.7}.hp-song{position:relative;display:grid;grid-template-columns:58px 49px minmax(0,1fr);align-items:center;gap:10px;min-height:76px;background:linear-gradient(115deg,color-mix(in srgb,var(--c) 14%,#141b30),#1a2035);border:1px solid color-mix(in srgb,var(--c) 60%,#35405b);border-radius:12px;padding:8px 10px}.hp-song:before{content:'';position:absolute;left:-11px;width:6px;height:6px;background:var(--c);border-radius:50%;box-shadow:0 0 9px var(--c)}.hp-year{font-size:23px;font-weight:900;color:var(--c);letter-spacing:-.05em;text-shadow:0 0 12px color-mix(in srgb,var(--c) 25%,transparent)}.hp-cover{position:relative;overflow:hidden;aspect-ratio:1;border-radius:7px;display:grid;place-items:center;background:linear-gradient(140deg,var(--c),#3b356e);box-shadow:inset 0 0 15px #ffffff30}.hp-cover i{width:72%;aspect-ratio:1;display:grid;place-items:center;border-radius:50%;background:repeating-radial-gradient(circle,#172137 0 2px,#35405e 3px 4px,#171e31 5px 7px);box-shadow:0 2px 7px #0005}.hp-cover i:after{content:'';width:27%;aspect-ratio:1;background:var(--c);border:2px solid #252b49;border-radius:50%}.hp-cover img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}.hp-artist{font-size:13px;line-height:1.25;font-weight:800;overflow-wrap:anywhere}.hp-title{font-size:12px;line-height:1.3;color:#bfcbe3;margin-top:4px;overflow-wrap:anywhere}.hp .hp-slot{min-height:44px;width:100%;background:transparent;border:0;display:flex;align-items:center;gap:7px;justify-content:center;color:#9daed0;font-size:11px;padding:3px}.hp-slot:before,.hp-slot:after{content:'';height:1px;background:#526185;flex:1;opacity:.65}.hp-slot b{display:grid;place-items:center;width:25px;height:25px;border:1px dashed #8293c1;border-radius:8px;font-size:17px}.hp .hp-slot.placed{color:#b8f36b;min-height:50px;background:#203d3866;border-radius:10px}.hp-slot.placed b{border:1px solid #b8f36b;background:#25453c}.hp-slot.placed:before,.hp-slot.placed:after{background:#b8f36b}.hp-waitlist .hp-song{margin-bottom:8px}.hp-center{padding:35px 7px 25px;text-align:center}.hp-center .hp-disc{width:86px;height:86px;margin:0 auto 20px;font-size:34px}.hp-center h1{font-size:30px;margin:10px 0}.hp-pulse{width:7px;height:7px;display:inline-block;background:#a9f478;border-radius:50%;box-shadow:0 0 12px #a9f478;animation:hpPulse 2s infinite}@keyframes hpPulse{50%{opacity:.45}}
#app .hp #music-settings .hm-panel{background:linear-gradient(135deg,#242d4bdf,#181e32ed);border-color:#47587c;border-radius:17px;padding:14px;margin:0 0 12px}#app .hp .hm-panel h2{font-size:16px}#app .hp .hm-panel .hm-choice{background:#141c32;border-color:#46557b;padding:10px;margin:5px 0}#app .hp .hm-panel .hm-choice:has(input:checked){border-color:#b8f36b;background:#223a37}#app .hp .hm-panel .hm-choice small{font-size:11px;overflow-wrap:anywhere}#app .hp .hm-panel .hm-link{max-width:none}#app .hp .hp-devices{display:grid;grid-template-columns:1fr 1fr;gap:8px}#app .hp .hp-devices .hm-choice{flex-direction:column;gap:5px}#app .hp .hp-devices .hm-choice strong{font-size:13px}#app .hp .hp-tests{font-size:12px;color:#aeb8d1;margin:10px 0}#app .hp .hp-tests summary{cursor:pointer;padding:7px 0}
.hp-playing .hp-content{display:flex;flex-direction:column;overflow:hidden;padding-bottom:8px}.hp-playing .hp-status,.hp-playing .hp-score{flex:none}.hp-playing .hp-timeline{flex:1;min-height:0;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;padding:0 4px 6px 9px;scrollbar-width:thin}.hp-playing .hp-timeline:before{display:none}.hp-playing .hp-song,.hp-playing .hp-slot{flex-shrink:0}.hp-playing .hp-song:before{left:-8px}
@media (max-width:360px){.hp-content{padding-inline:11px}.hp-header{padding-inline:11px}.hp-song{grid-template-columns:52px 44px 1fr;gap:7px}.hp-year{font-size:21px}.hp-artist{font-size:12px}.hp-title{font-size:11px}}
@media (orientation:landscape) and (min-width:480px){.hp-playing{width:min(100%,1100px)}.hp-playing .hp-header{padding:8px max(14px,env(safe-area-inset-right)) 5px max(14px,env(safe-area-inset-left))}.hp-playing .hp-brand{font-size:11px}.hp-playing .hp-tag{font-size:10px;padding:4px 8px}.hp-playing .hp-content{padding:0 max(12px,env(safe-area-inset-right)) 4px max(12px,env(safe-area-inset-left))}.hp-playing .hp-status{padding:5px 9px;margin:0 0 4px;border-radius:10px;gap:8px}.hp-playing .hp-status .hp-disc{width:30px;height:30px;font-size:15px}.hp-playing .hp-status .hp-kicker{font-size:8px}.hp-playing .hp-status h2{font-size:14px;margin:0 0 2px}.hp-playing .hp-status p{font-size:10px}.hp-playing .hp-score{margin:2px 0 3px;font-size:10px}.hp-playing .hp-score strong{font-size:12px}.hp-playing .hp-bar{height:3px;margin:0 0 3px}.hp-playing .hp-timeline{flex-direction:row;align-items:stretch;overflow-x:auto;overflow-y:hidden;padding:5px 3px 7px;gap:4px;scrollbar-color:#647f9a #182139;overscroll-behavior-x:contain;touch-action:pan-x}.hp-playing .hp-song:before{display:none}.hp-playing .hp-song{flex:0 0 116px;min-height:0;display:grid;grid-template-columns:1fr;grid-template-rows:auto auto minmax(0,1fr) auto;gap:3px;padding:5px;text-align:center;border-radius:9px;margin:0;align-items:center}.hp-playing .hp-year{grid-column:1;grid-row:1;font-size:22px;line-height:1}.hp-playing .hp-cover{grid-column:1;grid-row:3;max-height:100%;height:auto;width:auto;max-width:76px;justify-self:center;align-self:center;min-height:0;aspect-ratio:1;min-width:0;width:100%}.hp-playing .hp-details{display:contents}.hp-playing .hp-artist{grid-column:1;grid-row:2;font-size:10px;line-height:1.08}.hp-playing .hp-title{grid-column:1;grid-row:4;font-size:10px;line-height:1.1;margin:0;align-self:end}.hp-playing .hp-slot{flex:0 0 36px;min-height:0;width:36px;flex-direction:column;font-size:0;gap:4px;border-radius:8px;padding:2px}.hp-playing .hp-slot:before,.hp-playing .hp-slot:after{width:1px;height:auto;flex:1;max-height:18px}.hp-playing .hp-slot span{display:none}.hp-playing .hp-slot b{width:30px;height:34px;font-size:19px;flex:none}.hp-playing .hp-slot.placed{min-height:0}.hp-playing .hp-foot{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:6px max(12px,env(safe-area-inset-right)) max(6px,env(safe-area-inset-bottom)) max(12px,env(safe-area-inset-left))}.hp-playing .hp-foot p{margin:0;text-align:left;font-size:11px;flex:1}.hp-playing .hp-foot .hp-action{width:auto;min-width:145px;padding:9px 16px;margin:0;font-size:13px}}
@media (orientation:landscape) and (max-height:370px){.hp-playing .hp-header{padding-block:4px}.hp-playing .hp-status{padding-block:3px}.hp-playing .hp-year{font-size:19px}.hp-playing .hp-cover{max-width:56px}.hp-playing .hp-foot{padding-block:4px}.hp-playing .hp-foot .hp-action{padding-block:7px}}
/* Fix: die Kartenleiste besitzt einen eigenen scrollbaren Bereich und
   bereits aufgedeckte Karten dürfen nicht zugunsten der Lücken schrumpfen. */
#app .hp-playing .hp-timeline{display:flex;flex:1 1 0;min-height:0;align-items:stretch}
#app .hp-playing .hp-timeline>.hp-song{display:grid;flex:0 0 auto;min-height:76px;visibility:visible;opacity:1}
#app .hp-playing .hp-timeline>.hp-slot{flex-shrink:0}
.hp-timeline-sync{flex:none;padding:8px 10px;margin-bottom:8px;border:1px solid #d5a17680;border-radius:10px;background:#302016;color:#ffe2c4;display:flex;align-items:center;gap:8px;font-size:12px}
.hp-timeline-sync span{flex:1}
.hp-timeline-sync button{border:1px solid #d5a17680;border-radius:7px;background:#543721;color:#fff4e5;padding:6px 9px;margin:0;font-size:11px;white-space:nowrap}
@media (orientation:landscape) and (min-width:480px){#app .hp-playing .hp-timeline>.hp-song{flex:0 0 116px;min-height:0}}
/* Kompakte Luecken mit Black-Copper-Einschub. */
.hp-playing .hp-slot{min-height:28px;height:28px;margin:0;padding:0 7px;gap:10px;border-radius:9px;color:#a6bacf;touch-action:manipulation;overflow:hidden}
.hp-playing .hp-slot:before,.hp-playing .hp-slot:after{background:linear-gradient(90deg,transparent,#9eafc977);opacity:.85;flex:1;height:1px}
.hp-playing .hp-slot:after{background:linear-gradient(90deg,#9eafc977,transparent)}
.hp-playing .hp-slot .hp-gap-mark{width:26px;height:20px;display:grid;place-items:center;flex:none;color:#b1c2d6}
.hp-gap-mark svg{width:15px;height:15px;display:block}
.hp-playing .hp-slot:focus-visible{outline-offset:-2px}
.hp-playing .hp-slot.placed{height:auto;min-height:72px;margin:4px 0;padding:7px 10px;justify-content:flex-start;gap:10px;border:1px solid #dc8c59;background:radial-gradient(ellipse at 9% 50%,#49312c,#211b23 65%,#17151e);color:#ffca9e;box-shadow:inset 0 0 12px #dc8c5919,0 0 11px #dc8c5924;text-align:left}
.hp-playing .hp-slot.placed:before,.hp-playing .hp-slot.placed:after{display:none}
.hp-copper-disc{position:relative;display:grid;place-items:center;flex:none;width:47px;height:47px;border:1px solid #dc8c5966;border-radius:9px;background:radial-gradient(circle,#392725,#111017 75%);box-shadow:inset 0 0 8px #dc8c5922}
.hp-copper-disc:before,.hp-copper-disc:after{content:'';position:absolute;inset:5px;border:1px solid #dc8c5955;border-top-color:#ffca9e;border-radius:50%;animation:hpSpin 9s linear infinite}
.hp-copper-disc:after{inset:10px;animation-direction:reverse;animation-duration:6s}
.hp-copper-disc i{font-style:normal;display:grid;place-items:center;width:22px;height:22px;border-radius:50%;color:#211319;background:radial-gradient(circle at 30% 20%,#ffddb7,#dc8c59 70%,#99603f);font-size:15px;font-weight:900;z-index:1}
.hp-slot-copy{flex:1;display:grid;gap:4px;line-height:1.2;font-size:12px;min-width:0}
.hp-slot-copy strong{font-size:13px;color:#ffca9e}.hp-slot-copy small{color:#d8b8a7;font-size:11px}
.hp-slot-confirm{font-size:15px;color:#ffca9e;flex:none}
@media (orientation:landscape) and (min-width:480px){
 .hp-playing .hp-slot{flex:0 0 28px;width:28px;height:auto;min-height:0;padding:3px;gap:4px;margin:0}
 .hp-playing .hp-slot:before,.hp-playing .hp-slot:after{width:1px;height:auto;max-height:22px;background:#9eafc977}
 .hp-playing .hp-slot .hp-gap-mark{display:grid;width:20px;height:25px;transform:rotate(-90deg)}
 .hp-playing .hp-slot.placed{flex:0 0 112px;width:112px;height:auto;min-height:0;margin:0;padding:6px 4px;justify-content:center;align-items:center;gap:7px;text-align:center}
 .hp-playing .hp-slot.placed .hp-copper-disc{display:grid}.hp-playing .hp-slot.placed .hp-slot-copy{display:grid;flex:0 1 auto;font-size:11px}.hp-slot-copy strong{font-size:12px}.hp-playing .hp-slot.placed .hp-slot-confirm{display:block;font-size:12px}
}
#app:has(>#hr-phone){overflow:auto;}
@media(prefers-reduced-motion:reduce){.hp *{animation:none!important;scroll-behavior:auto!important}}

.hp-header .hp-brand{flex:1;font-size:10px;letter-spacing:.08em}.hp-header:has(.hp-pause-button){gap:6px;padding-top:max(10px,env(safe-area-inset-top));padding-bottom:10px}.hp-token-count,.hp .hp-pause-button{flex:none;padding:7px 9px;border:1px solid #dc8c5966;background:#2e2429;color:#ffca9e;border-radius:8px;font-size:13px;font-weight:800}.hp .hp-pause-button{width:37px;max-width:37px;border-color:#65758c;color:#e5edf8;background:#182335;min-width:37px}.hp-header:has(.hp-pause-button) .hp-brand{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.hp-header:has(.hp-pause-button) .hp-tag{flex:none}.hp-token-actions button{width:auto}.hp-pause-pending button{width:auto}.hp-playing .hp-status.compact{min-height:40px;padding:8px 10px;justify-content:center;text-align:center;margin:0 0 7px;border-radius:9px}.hp-status.compact h2{font-size:14px;margin:0;line-height:1.2}.hp-status.compact p{margin-top:3px;font-size:12px}.hp-playing .hp-score{margin-top:6px}.hp-token-actions{flex:none;display:flex;gap:6px;margin:0 0 6px}.hp .hp-token-actions button,.hp-pause-pending button{flex:1;border:1px solid #8e6e60;background:#282128;color:#ffca9e;border-radius:8px;padding:8px 5px;font-size:11px;font-weight:700;line-height:1.2}.hp-token-actions button.requested{background:#4b3329;border-color:#ffca9e}.hp-token-vote{flex:none;display:grid;gap:6px;text-align:center;background:#241d27;border:1px solid #dc8c5988;border-radius:10px;padding:8px;margin-bottom:6px;color:#ffca9e}.hp-token-vote small{color:#d8c8c0;font-size:11px}.hp-token-vote .hp-token-actions{margin:0}.hp-token-vote button[data-game-action=yes]{background:#194330;border-color:#62d89f;color:#b7f9d1}.hp-token-vote button[data-game-action=no]{background:#452731;border-color:#ef8c94;color:#ffbec1}.hp-token-result{flex:none;text-align:center;padding:5px;color:#ffca9e;font-weight:bold;font-size:13px}.hp-pause-overlay{position:absolute;inset:0;z-index:30;background:#0b111cbd;backdrop-filter:blur(5px);display:grid;place-items:center;padding:18px}.hp-pause-overlay section{width:100%;max-width:330px;text-align:center;border:1px solid #dc8c59aa;border-radius:16px;background:#202a38;padding:24px 12px}.hp-pause-overlay h2{margin:10px 0;font-size:20px}.hp-pause-overlay p{font-size:13px;color:#ffca9e}.hp-pause-overlay small{display:block;font-size:12px;color:#b9c9d7;margin:10px 0}.hp-pause-symbol{display:grid;place-items:center;width:60px;height:60px;border-radius:50%;background:#35262a;color:#ffca9e;border:1px solid #dc8c59;font-size:27px;margin:auto}.hp-pause-pending{position:absolute;z-index:9;bottom:env(safe-area-inset-bottom,0px);left:0;right:0;background:#30251f;color:#ffca9e;text-align:center;font-size:12px;padding:5px}.hp-flash-good:after,.hp-flash-bad:after{content:'';position:absolute;inset:0;z-index:15;pointer-events:none;animation:hpScreenFlash 1.65s ease-out both;box-shadow:inset 0 0 90px 20px var(--flash);border:2px solid var(--flash)}.hp-flash-good{--flash:#4ade80}.hp-flash-bad{--flash:#ef4444}@keyframes hpScreenFlash{0%{opacity:0}15%{opacity:.8}100%{opacity:0}}@media(prefers-reduced-motion:reduce){.hp-flash-good:after,.hp-flash-bad:after{animation-duration:.01ms}}
/* Black Copper – ausschliesslich Smartphone-Oberflaechen.
   Karten, Spielerfarben, Aufloese- und Abstimmungssignale bleiben unveraendert. */
body:has(#app > .hp),#app:has(>.hp){background:#0d0b10;}
.hp{--mint:#ffca9e;--dim:#c7b9b2;--hp-copper:#dc8c59;--hp-copper-light:#ffca9e;--hp-edge:#9d715650;--hp-surface:linear-gradient(145deg,#2c2225ed,#17151def);background:radial-gradient(ellipse at 50% 5%,#493029 0%,#211b23 40%,#101017 83%);color:#f7f0eb;}
.hp-ambient i{background:linear-gradient(145deg,#d28d5140,#8e4e2910);}
.hp-ambient i:nth-child(2){background:linear-gradient(145deg,#c7793e28,#e5af7a06);}
.hp-ambient i:nth-child(3){background:linear-gradient(145deg,#a65d3b32,#6e473808);}
.hp .hp-brand b{color:var(--hp-copper-light);}
.hp button:focus-visible,.hp select:focus-visible,.hp input:focus-visible{outline-color:var(--hp-copper-light);}
.hp .hp-tag{border-color:#9c735c80;background:#241c24d9;color:#eed8c7;}
.hp .hp-tag.gold{border-color:#f5c46b;color:#f9d88d;}
.hp .hp-panel,#app .hp #music-settings .hm-panel{background:var(--hp-surface);border-color:var(--hp-edge);}
.hp .hp-heading small,.hp .hp-note,.hp .hp-person small,.hp .hp-field label,.hp .hp-foot p,.hp .hp-status p,.hp .hp-score{color:#c7b9b2;}
.hp .hp-field select,.hp .hp-field input,.hp .hp-profile input,#app .hp .hm-panel .hm-field{background:#16141b;border:1px solid #986d565e;border-radius:10px;color:#f7f0eb;}
.hp input[type=checkbox],#app .hp .hm-panel .hm-choice input{accent-color:#dc8c59;}
.hp .hp-action{background:linear-gradient(110deg,#f3c49c,#d38b59 65%,#bb7448);color:#251711;box-shadow:0 4px 22px #dc8c592b;}
.hp .hp-secondary,.hp .hp-pause-button{background:#251e25;border-color:#a47b636e;color:#f1ddcf;}
.hp .hp-foot{background:#17131bf5;border-top-color:#a87a5955;box-shadow:0 -8px 24px #100c1170;}
.hp .hp-status:not(.good):not(.bad){border-color:#b9805766;background:linear-gradient(115deg,#3b2b29,#241f29);}
.hp .hp-status.wait{border-color:#86685866;background:#29232b;}
.hp .hp-disc{border-color:#dc8c5988;background:repeating-radial-gradient(circle,#171219 0 3px,#855a424f 4px 5px,#21191d 6px 8px);color:#ffca9e;box-shadow:0 0 17px #dc8c5938;}
.hp .hp-bar{background:#43322f;}
.hp .hp-bar i{background:linear-gradient(90deg,#9a5d40,#e3a571,#ffca9e);}
.hp .hp-timeline:before{background:linear-gradient(#ba7d55,#e6aa77);}
.hp-playing .hp-slot:not(.placed){color:#c7a894;}
.hp-playing .hp-slot:not(.placed):before{background:linear-gradient(90deg,transparent,#c49a7977);}
.hp-playing .hp-slot:not(.placed):after{background:linear-gradient(90deg,#c49a7977,transparent);}
.hp-playing .hp-slot .hp-gap-mark{color:#d7b69f;}
.hp .hp-timeline{scrollbar-color:#956a51 #201921;}
.hp .hp-stat-grid>div{background:linear-gradient(140deg,#2b2226,#19151c);border-color:#95694f66;}
.hp .hp-stat-grid small{color:#c7b9b2;}
.hp .hp-pause-overlay{background:#100d14c9;}
.hp .hp-pause-overlay section{background:linear-gradient(145deg,#312428,#1a161e);}
.hp .hp-pause-overlay small{color:#c7b9b2;}
#app .hp .hm-panel .hm-choice{background:#1b171e;border-color:#95694f66;}
#app .hp .hm-panel .hm-choice:has(input:checked){border-color:#dc8c59;background:#382921;}
#app .hp .hm-panel .hm-link{border-color:#dc8c59;color:#ffca9e;}
#app .hp .hp-tests,#app .hp .hm-panel .hm-choice small,#app .hp .hm-panel .hm-note{color:#c7b9b2;}
@media (orientation:landscape) and (min-width:480px){.hp-playing .hp-slot:not(.placed):before,.hp-playing .hp-slot:not(.placed):after{background:#c49a7977;}}

`;
  document.head.appendChild(style);
  window.HitsterCardQR?.raiseTheme?.();
}
function phoneHeader(tag, gold=false){
  return `<div class="hp-ambient" aria-hidden="true"><i></i><i></i><i></i></div><header class="hp-header"><div class="hp-brand">♫ MUSIC <b>MIX</b></div><span class="hp-tag ${gold?'gold':''}">${tag}</span></header>`;
}
function renderPhoneLobbyPlayers(players){
  const list=app.querySelector("#hp-players"); if(!list) return;
  const key=JSON.stringify(players.map(p=>[p.id,p.name,p.isHost])); if(list.dataset.key===key) return;
  list.dataset.key=key;
  list.innerHTML=players.map((p,i)=>`<div class="hp-person"><div class="hp-avatar" style="--c:${HP_COLORS[i%5]}">${escapeHtml(Array.from(p.name||'?')[0])}</div>${escapeHtml(p.name)}<small>${p.isHost?'Spielleiter':p.id===currentPlayer?.id?'Du':'Dabei'}</small></div>`).join("");
  const count=app.querySelector("#hp-count"); if(count) count.textContent=players.length+" / 8";
}
function arrangePhoneMusic(){
  const panel=app.querySelector("#music-settings .hm-panel"); if(!panel)return;
  const heading=panel.querySelector('h2');if(heading)heading.textContent='♫ Soundcheck';
  const choices=[...panel.querySelectorAll(".hm-choice")];
  const main=choices.filter(x=>['window','helper'].includes(x.querySelector('input')?.value));
  if(main.length===2){const row=document.createElement('div');row.className='hp-devices';main[0].before(row);main.forEach(x=>{const desc=x.querySelector('small');if(desc){desc.title=desc.textContent;desc.textContent=x.querySelector('input').value==='window'?'Spotify im separaten Fenster':'Musik-Hilfsseite im zweiten Chrome-Fenster';}row.append(x);});}
  const tests=choices.filter(x=>!main.includes(x));
  const label=[...panel.querySelectorAll('.hm-label')].find(x=>x.textContent.includes('Weitere Wiedergabearten'));
  if(label&&tests.length){const details=document.createElement('details');details.className='hp-tests';const summary=document.createElement('summary');summary.textContent=label.textContent;details.append(summary);const confirmationStatus=panel.querySelector('[data-hm=selection-status]');if(confirmationStatus)confirmationStatus.after(details);else label.before(details);label.remove();tests.forEach(x=>details.append(x));}
}
function keepPhoneSelectionVisible(center=false){
  const strip=app.querySelector('.hp-timeline'), slot=strip?.querySelector('.hp-slot.placed'); if(!slot)return;
  const r=slot.getBoundingClientRect(), box=strip.getBoundingClientRect();
  if(center||r.left<box.left+6||r.right>box.right-6||r.top<box.top+6||r.bottom>box.bottom-6) slot.scrollIntoView({block:hpOrientation.matches?'nearest':'center',inline:hpOrientation.matches?'center':'nearest',behavior:'instant'});
}
const hpOrientation=matchMedia('(orientation:landscape) and (min-width:480px)');
const hpRotate=()=>requestAnimationFrame(()=>{if(currentView==='phone-game')keepPhoneSelectionVisible(true);});
if(hpOrientation.addEventListener)hpOrientation.addEventListener('change',hpRotate);else hpOrientation.addListener(hpRotate);

function showJoinPage(code) {
  stopRealtime();
  currentView = "join-page";

  app.classList.remove("lobby-screen");
  app.classList.remove("game-screen");

  ensurePhoneDesign();
  app.innerHTML = `<div class="hp hp-join">${phoneHeader('LOBBY · '+escapeHtml(code))}<div class="hp-content"><div class="hp-center"><div class="hp-disc">♫</div><div class="hp-kicker">Die Musik verbindet</div><h1>Du bist dabei!</h1><p class="hp-muted">Gib deinen Namen ein und steig ins Spiel ein.</p></div><div class="hp-panel hp-field"><label for="player-name">Dein Spielername</label><input id="player-name" type="text" placeholder="Dein Name" maxlength="20" autocomplete="nickname"><p id="lobby-message" class="hp-note" role="status"></p></div><details class="hp-panel hp-profile"><summary>Vorhandenes Profil wiederherstellen</summary><div class="hp-field"><label for="restore-code">Wiederherstellungscode</label><input id="restore-code" type="password" autocomplete="off" autocapitalize="none" spellcheck="false"><button id="restore-profile" class="hp-secondary" type="button">Profil wiederherstellen</button><p id="restore-message" class="hp-note" role="status"></p></div></details></div><footer class="hp-foot"><button id="join-game" class="hp-action">Spiel beitreten →</button></footer></div>`;

  bindJoinProfile(code);
  document.querySelector("#join-game")
    .addEventListener("click", () => joinGame(code));

  document.querySelector("#player-name")
    .addEventListener("keydown", event => {
      if (event.key === "Enter") joinGame(code);
    });
}

async function joinGame(code) {
  const nameInput = document.querySelector("#player-name");
  const name = nameInput.value.trim();

  if (!name) {
    document.querySelector("#lobby-message").textContent =
      "Bitte gib zuerst deinen Namen ein.";
    nameInput.focus();
    return;
  }

  const button = document.querySelector("#join-game");
  button.disabled = true;
  button.textContent = "Beitritt läuft ...";

  try {
    const lobby = await loadLobby(code);

    if (lobby.status !== "waiting") {
      throw new Error("Das Spiel hat bereits begonnen.");
    }

    const profile = await ensureProfile();
    const playerId = profile.player_id;
    localStorage.setItem(PROFILE_NAME_KEY,name);
    const players = lobby.players || [];

    const existingPlayer = players.find(
      player => player.id === playerId
    );

    if (existingPlayer) {
      currentPlayer = existingPlayer;
      showJoinedPage(code);
      return;
    }

    const newPlayer = {
      id: playerId,
      profile_id: profile.id,
      name,
      isHost: players.length === 0
    };

    const previousPlayers = JSON.stringify(players);
    players.push(newPlayer);

    const { data: updatedLobby, error } = await db
      .from("game_lobbies")
      .update({ players })
      .eq("id", lobby.id).eq("status", "waiting").eq("players", previousPlayers)
      .select()
      .single();

    if (error) throw error;

    currentPlayer = newPlayer;
    currentLobby = updatedLobby;

    showJoinedPage(code);

  } catch (error) {
    console.error(error);

    const message = document.querySelector("#lobby-message");
    if (message) message.textContent = error.message;

    button.disabled = false;
    button.textContent = "Spiel beitreten";
  }
}


// ==========================================
// SMARTPHONE – LOBBY
// ==========================================


function showJoinedPage(code) {
  stopRealtime();
  currentView = "phone-lobby";
  app.classList.add("startseite");

  app.classList.remove("lobby-screen");
  app.classList.remove("game-screen");

  const isHost = currentPlayer && currentPlayer.isHost;

  ensurePhoneDesign();
  app.innerHTML = `<div class="hp hp-lobby">${phoneHeader('<span class="hp-pulse"></span> &nbsp; LOBBY '+escapeHtml(code))}
    <div class="hp-content"><div class="hp-hero"><div class="hp-kicker">${isHost?'Du bist Spielleiter':'Du bist verbunden'}</div><h1>Hallo, ${escapeHtml(currentPlayer.name)}!</h1><p>${isHost?'Mach die Runde startklar.':'Warte, bis der Spielleiter startet.'}</p></div>
    <div class="hp-panel"><div class="hp-heading"><h2>Mitspieler</h2><small id="hp-count"></small></div><div class="hp-avatars" id="hp-players" aria-live="polite"></div></div>
    ${isHost?`<div class="hp-panel"><div class="hp-heading"><h2>Spieleinstellungen</h2></div><div class="hp-fields"><div class="hp-field"><label for="game-mode">Spielmodus</label><select id="game-mode" aria-describedby="game-mode-hint">${Object.entries(GAME_MODES).map(([id,mode])=>`<option value="${escapeHtml(id)}">${escapeHtml(id===DEFAULT_GAME_MODE?'Klassisch':mode.label)}</option>`).join('')}</select></div><div class="hp-field"><label for="target-cards">Karten zum Sieg</label><select id="target-cards">${[5,10,15,20].map(n=>`<option value="${n}">${n} Karten</option>`).join('')}</select></div></div><div id="mm-token-options" class="hp-field" style="margin-top:12px"><label><input id="tokens-enabled" type="checkbox" checked style="width:auto;vertical-align:middle;margin-right:6px"> Tokensystem</label><label for="start-tokens">Starttokens pro Spieler</label><select id="start-tokens">${[0,1,2,3].map(n=>`<option value="${n}" ${n===2?'selected':''}>${n}</option>`).join('')}</select></div><p id="game-mode-hint" class="hp-note">Weitere Themen können später ergänzt werden.</p></div><div id="music-settings"></div>`:`<div class="hp-panel"><h2><span class="hp-pulse"></span> &nbsp; Gleich geht’s los</h2><p class="hp-note">Dein Spielleiter bereitet die Runde vor.</p></div>`}
    ${profilePanel()}<button id="leave-game" class="hp-secondary">Lobby verlassen</button></div><footer class="hp-foot">${isHost?'<button id="start-game" class="hp-action">Spiel starten →</button>':'<p><span class="hp-pulse"></span> &nbsp; Warte auf den Spielleiter</p>'}</footer></div>`;
  renderPhoneLobbyPlayers(currentLobby?.players || [currentPlayer]);
  bindProfilePanel(app);

  if (isHost) {
    document.querySelector("#game-mode").value = getLobbyGameMode(currentLobby);
    const target = Number(currentLobby?.game_state?.target_cards || 10);
    document.querySelector("#target-cards").value = String([5,10,15,20].includes(target) ? target : 10);
    window.HitsterMusicSettings?.mount(
      document.querySelector("#music-settings"),
      code,
      { send: command => sendMusicWindowRequest(code, command) }
    );

    const tokenToggle=document.querySelector('#tokens-enabled'), tokenStart=document.querySelector('#start-tokens');
    tokenToggle.checked=currentLobby?.game_state?.tokens_enabled!==false;
    tokenStart.value=String(currentLobby?.game_state?.start_tokens??2);
    const refreshModeSettings=()=>{
      const mode=document.querySelector('#game-mode').value, quizMode=window.MixModesCore.known(mode);
      document.querySelector('label[for="target-cards"]').textContent=quizMode?'Runden':'Karten zum Sieg';
      for(const option of document.querySelector('#target-cards').options)option.textContent=option.value+(quizMode?' Runden':' Karten');
      document.querySelector('#mm-token-options').hidden=quizMode;
      document.querySelector('#game-mode-hint').textContent=quizMode?window.MixModesCore.MODES[mode].hint:'Weitere Themen können später ergänzt werden.';
      tokenStart.disabled=quizMode||!tokenToggle.checked;
    };
    refreshModeSettings();
    let settingsQueue=Promise.resolve();
    const syncSettings=()=>{
      refreshModeSettings();
      const options={target_cards:Number(document.querySelector('#target-cards').value),game_mode:document.querySelector('#game-mode').value,tokens_enabled:tokenToggle.checked,start_tokens:Number(tokenStart.value)};
      const hostId=currentPlayer?.id;
      settingsQueue=settingsQueue.catch(()=>{}).then(async()=>{
        for(let attempt=0;attempt<4;attempt++){
          const {data:latest,error}=await db.from('game_lobbies').select('*').eq('code',code).single();if(error)throw error;
          if(latest.status!=='waiting'||!latest.players?.some(p=>p.id===hostId&&p.isHost))return;
          let q=db.from('game_lobbies').update({game_state:{...latest.game_state,...options}}).eq('id',latest.id).eq('status','waiting');
          q=latest.game_state==null?q.is('game_state',null):q.eq('game_state',JSON.stringify(latest.game_state));
          const {data,error:writeError}=await q.select('id');if(writeError)throw writeError;if(data?.length)return;
        }
        throw Error('Einstellungen konnten nicht synchronisiert werden.');
      }).catch(e=>{console.warn('Lobby-Einstellungen:',e);const hint=document.getElementById('game-mode-hint');if(hint)hint.textContent='Anzeige am Spielfeld nicht aktualisiert. Deine Auswahl gilt weiterhin beim Spielstart.';});
    };
    for(const el of [tokenToggle,tokenStart,document.querySelector('#game-mode'),document.querySelector('#target-cards')])el.addEventListener('change',syncSettings);
    arrangePhoneMusic();
    document.querySelector("#start-game")
      .addEventListener("click", () => {
        const target = Number(
          document.querySelector("#target-cards").value
        );

        const gameMode = document.querySelector("#game-mode").value;
        startGame(code, target, gameMode, tokenToggle.checked, Number(tokenStart.value));
      });
  }

  document.querySelector("#leave-game")
    .addEventListener("click", () => leaveLobby(code));

  subscribeToLobby(code);
}



// ==========================================
// SPIELSTART – KARTENSTAPEL ERSTELLEN
// ==========================================


async function startGame(code, targetCards = 10, gameMode = DEFAULT_GAME_MODE, tokensEnabled = true, startTokens = 2) {
  if (!currentPlayer || !currentPlayer.isHost) return;

  const button = document.querySelector("#start-game");

  if (button) {
    button.disabled = true;
    button.textContent = "Spiel startet ...";
  }

  try {
    const lobby = await loadLobby(code);
    const players = lobby.players || [];
    if (lobby.status !== "waiting" || !players.some(p => p.id === currentPlayer.id && p.isHost)) throw new Error("Die Lobby ist nicht startbereit.");

    if (!players.length) {
      throw new Error("Es sind keine Spieler in der Lobby.");
    }

    const songPool = getGameModeSongs(gameMode, window.songs);
    const recentSongs=getRecentSongs(lobby);
    if (songPool.length < players.length + 1) {
      throw new Error("Dieser Spielmodus enthält zu wenige Songs für die Spielrunde.");
    }

    if (![5, 10, 15, 20].includes(targetCards)) {
      throw new Error("Ungültige Zielanzahl.");
    }

    const playbackMode = window.HitsterMusicSettings?.getPlaybackMode?.();
    if (!["window", "helper", "receiver", "app", "browser"].includes(playbackMode)) {
      throw new Error("Bitte zuerst die Wiedergabeart (PC / Laptop oder iPad) auswählen und bestätigen.");
    }
    if (["window", "receiver", "helper"].includes(playbackMode) && ((lobby.game_state?.music_window?.target || "window") !== playbackMode || lobby.game_state?.music_window?.action !== "open" || lobby.game_state.music_window.status !== "open" || lobby.game_state.music_window.request_id !== window.HitsterMusicSettings?.getWindowRequestId())) {
      throw new Error(playbackMode === "helper" ? "Bitte zuerst die Musik-Hilfsseite am iPad öffnen und den Musik-Tab vorbereiten. Auf die Rückmeldung am Handy warten." : playbackMode === "receiver" ? "Bitte zuerst den Chrome-Musikempfänger verbinden, Spotify öffnen und auf die Rückmeldung am Handy warten." : "Bitte zuerst das Spotify-Fenster auf der Spielzentrale öffnen und auf die Rückmeldung am Handy warten.");
    }

    if(window.MixModesCore.known(gameMode)){
      if(!["window","helper"].includes(playbackMode))throw Error("Für diesen Modus bitte PC / Laptop oder die iPad-Musik-Hilfsseite verwenden.");
      const patch=window.MixModesCore.create(gameMode,songPool,players,targetCards,playbackMode,createId(),Date.now(),Math.random,recentSongs);
      patch.game_state.music_problem_log=musicProblemLog(lobby);
      patch.game_state.classic_tokens_enabled=Boolean(tokensEnabled);
      patch.game_state.classic_start_tokens=Number(startTokens);
      const {data,error}=await db.from("game_lobbies").update(patch).eq("id",lobby.id).eq("status","waiting").eq("players",JSON.stringify(players)).select("id");
      if(error)throw error;
      if(!data?.length)throw Error("Die Lobby hat sich verändert. Bitte erneut starten.");
      return;
    }

    // Neue Songs zufällig mischen, bereits gezogene Titel erst als Reserve.
    const deck = window.MixModesCore.variedDeck(songPool,recentSongs);
    if(deck.length<players.length+1)throw new Error("Zu wenige unterschiedliche Songs für dieses Spiel.");

    // Jeder Spieler erhält eine zufällige Startkarte
    const timelines = {};

    players.forEach(player => {
      timelines[player.id] = [deck.pop()];
    });

    // Erste Karte für den ersten Spielzug ziehen
    const firstCard = deck.pop();

    const currentCard = {
      song: firstCard,
      player_id: players[0].id,
      position: null,
      revealed: false,
      correct: null
    };

    const { data, error } = await db
      .from("game_lobbies")
      .update({
        status: "started",
        current_player_index: 0,
        timelines,
        current_card: currentCard,
        game_deck: deck,
        round_number: 1,

        // Neue Spieleinstellungen
        game_state: {
          target_cards: targetCards,
          game_mode: gameMode,
          round_session: createId(),
          recent_song_keys: window.MixModesCore.recentHistory(recentSongs,[...Object.values(timelines).flat(),firstCard]),
          music_problem_log:musicProblemLog(lobby),
          intro_pending: true,
          music_playback: playbackMode,
          phase: "normal",
          tokens_enabled: Boolean(tokensEnabled),
          start_tokens: [0,1,2,3].includes(startTokens)?startTokens:2,
          token_balances: Object.fromEntries(players.map(p=>[p.id,tokensEnabled?([0,1,2,3].includes(startTokens)?startTokens:2):0])),
          stats: Object.fromEntries(players.map(p=>[p.id,{correct:0,wrong:0,earned:0,skipped:0}])),
          correct_streaks: {},
          finishing_players: [],
          tiebreak_players: [],
          tiebreak_round: 0,
          first_target_player: null
        }
      })
      .eq("code", code).eq("status", "waiting").eq("players", JSON.stringify(players)).select("id");

    if (error) throw error;
    if (!data?.length) throw new Error("Die Spielerliste hat sich geändert. Bitte erneut starten.");

  } catch (error) {
    console.error(error);
    alert("Das Spiel konnte nicht gestartet werden: " + error.message);

    if (button) {
      button.disabled = false;
      button.textContent = "Spiel starten";
    }
  }
}



// ==========================================
// TABLET – SPIELANSICHT
// ==========================================


let lobbyFlyers=[];
function captureLobbyPlayers(){
  lobbyFlyers=[];if(currentView!=='host-lobby'||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  const nodes=app.querySelectorAll('[data-hl-player]');
  lobbyFlyers=Array.from(nodes).map(el=>({rect:el.getBoundingClientRect(),name:el.querySelector('.hl-name')?.textContent||'',color:el.style.getPropertyValue('--hl-accent')}));
}
function animateLobbyPlayers(){
  const snapshots=lobbyFlyers;lobbyFlyers=[];if(!snapshots.length)return;
  const targets=app.querySelectorAll('.ntb-player-pill');
  snapshots.forEach((p,i)=>{const target=targets[i];if(!target||!p.rect.width||!target.animate)return;
    const to=target.getBoundingClientRect(),r=p.rect;if(!to.width)return;
    const ghost=document.createElement('div');ghost.textContent=p.name;ghost.setAttribute('aria-hidden','true');
    Object.assign(ghost.style,{position:'fixed',zIndex:'9999',pointerEvents:'none',left:r.left+'px',top:r.top+'px',width:r.width+'px',height:r.height+'px',display:'grid',placeItems:'center',border:'1px solid '+p.color,borderRadius:'10px',background:'#1c202b',color:p.color,font:'bold 15px Arial',whiteSpace:'nowrap',overflow:'hidden',transformOrigin:'top left',boxShadow:'0 0 18px '+p.color+'55'});
    document.body.append(ghost);const anim=ghost.animate([{transform:'none',opacity:1},{transform:`translate(${to.left-r.left}px,${to.top-r.top}px) scale(${to.width/r.width},${to.height/r.height})`,opacity:0}],{duration:750,easing:'cubic-bezier(.2,.7,.2,1)',fill:'forwards'});anim.finished.catch(()=>{}).finally(()=>ghost.remove());
  });
}

async function showTabletGameScreen(code) {
  captureLobbyPlayers();
  stopRealtime();
  currentView = "tablet-game";
  currentPlayer = null;

  app.classList.remove("startseite");
  app.classList.remove("lobby-screen");
  app.classList.add("game-screen");

  try {
    await loadLobby(code);
    renderTabletGame();
    subscribeToLobby(code);
  } catch (error) {
    console.error(error);
    showError(error.message);
  }
}

let boardPauseBusy=false;
function syncBoardPause(lobby){
  const board=document.querySelector('#three-board');
  if(!board)return;
  const pause=lobby.game_state?.pause;
  board.classList.toggle('game-paused',Boolean(pause?.active));
  let overlay=board.querySelector('.board-pause-overlay');
  if(!pause?.active){overlay?.remove();return;}
  if(!overlay){overlay=document.createElement('div');overlay.className='board-pause-overlay';board.append(overlay);}
  const name=escapeHtml(lobby.players.find(p=>p.id===pause.by)?.name||'Spieler');
  const mode=lobby.game_state?.music_playback;
  const manual=mode!=='window'||!window.HitsterMusicSettings?.pauseHelperAvailable?.();
  overlay.innerHTML=`<section><div class="board-pause-symbol">Ⅱ</div><h2>Spiel pausiert</h2><p>${name} hat das Spiel pausiert.</p><small>${manual?'Musik bei Bedarf manuell pausieren und vor dem Fortsetzen wieder starten.':'Musik wird über den Windows Audio Helper angehalten.'}</small></section>`;
}
async function activateBoardPause(lobby){
  if(boardPauseBusy||!lobby.game_state?.pause||lobby.game_state.pause.active||(lobby.current_card?.revealed&&!voteOpen(lobby)))return;
  boardPauseBusy=true;
  try{
    const {data:latest,error}=await db.from('game_lobbies').select('*').eq('id',lobby.id).single();if(error)throw error;
    if(!sameGame(lobby,latest)||getBoardTurnKey(latest)!==getBoardTurnKey(lobby)||(latest.current_card?.revealed&&!voteOpen(latest))||!latest.game_state?.pause||latest.game_state.pause.active)return;
    const result=await guardedWrite(latest,{game_state:{...latest.game_state,pause:{...latest.game_state.pause,active:true}}});
    if(result&&currentView==='tablet-game'&&sameGame(currentLobby,result)){currentLobby=result;renderTabletGame();}
  }catch(e){console.error('Pause:',e);}
  finally{boardPauseBusy=false;}
}
async function waitForTokenVote(board,key,session){
  const alive=()=>board.isConnected&&currentView==='tablet-game'&&resultSession(currentLobby)===session&&getBoardTurnKey(currentLobby)===key;
  while(alive()&&(voteOpen(currentLobby)||pauseActive(currentLobby))){
    if(voteOpen(currentLobby)&&pauseRequested(currentLobby)&&!pauseActive(currentLobby))void activateBoardPause(currentLobby);
    await new Promise(r=>setTimeout(r,150));
  }
  if(!alive())return;
  await window.HitsterMusicSettings?.waitForPauseCommand?.();
  if(!alive())return;
  const vote=currentLobby.current_card?.token_vote;
  if(tokensOn(currentLobby)&&vote?.status==='accepted'&&board.dataset.awardKey!==key){
    board.dataset.awardKey=key;
    const player=currentLobby.current_player_index||0;
    await window.playTokenAward?.(player,tokenBalance(currentLobby,currentLobby.players[player]?.id));
  }
}
function renderTabletGame() {
  document.body.classList.add("board-active");
  ensureBoardFullscreenButton();
  const lobby = currentLobby;
  if (!lobby) return;
  rememberLobbySongHistory(lobby);
  if(window.MixModesUI.isQuiz(lobby)){window.MixModesUI.renderBoard(lobby);return;}
  if(lobby.status==="started"&&!classicTimelineComplete(lobby)){
    if(!app.querySelector("#three-board"))app.innerHTML='<div style="padding:24px;color:#ffdfbd;text-align:center"><h2>Spielstand wird geladen</h2><p>Die Startkarten werden erneut abgerufen.</p><button id="board-sync-retry">Neu laden</button></div>';
    const retry=app.querySelector("#board-sync-retry");
    if(retry)retry.onclick=()=>void lobbyRefresh?.(true);
    return;
  }

  if (!lobby.game_state?.intro_pending) window.HitsterMusicSettings?.syncWindowGame(lobby);

  const players = lobby.players || [];
  const timelines = lobby.timelines || {};
  const playerIndex = lobby.current_player_index || 0;
  const activePlayer = players[playerIndex];
  const currentCard = lobby.current_card;
  const turnKey = getBoardTurnKey(lobby);
  let threeBoard = document.querySelector("#three-board");
  syncBoardPause(lobby);
  syncMusicProblemBoard(lobby,threeBoard);

  // Während einer Animation den neuesten Zustand in currentLobby behalten.
  // Erst nach dem Teleport wird der nächste Spielzug gezeichnet.
  if (threeBoard?.dataset.revealInProgress === "1" ||
      threeBoard?.dataset.startDealDone === "0" ||
      (threeBoard?.dataset.turnTransitionKey === turnKey && lobby.status === "started")) return;

  if (lobby.status === "finished" && (!threeBoard || !currentCard?.revealed ||
      threeBoard.dataset.lastRevealKey === turnKey)) {
    if (threeBoard && typeof window.playBoardFinale === "function" && threeBoard.dataset.finaleDone !== "1") {
      if (threeBoard.dataset.finaleRunning === "1") return;
      threeBoard.dataset.finaleRunning = "1";
      const session=resultSession(lobby), ranking=resultRanking(lobby), winners=ranking.filter(p=>p.place===1);
      window.playBoardFinale(winners,ranking[0]?.cards || 0).catch(console.error).finally(()=>{
        if(currentView!=="tablet-game" || !threeBoard.isConnected || currentLobby?.status!=="finished" || resultSession(currentLobby)!==session)return;
        threeBoard.dataset.finaleDone="1"; renderTabletGame();
      });
      return;
    }
    renderGameResults(lobby);
    return;
  }
  if (!activePlayer || !players.length) return;

  if (!threeBoard) {
    app.innerHTML = `<div id="three-board" class="three-board"></div>`;
    threeBoard = document.querySelector("#three-board");
  }
  if (!threeBoard.querySelector(".ntb-root")) window.init3DBoard(threeBoard);
  syncBoardPause(lobby);
  syncMusicProblemBoard(lobby,threeBoard);

  const cardsForBoard = [];
  players.forEach((player, pIdx) => {
    (timelines[player.id] || []).forEach((song, cIdx) => {
      cardsForBoard.push({ ...song,
        id: song.id ?? `p${pIdx}-c${cIdx}`,
        playerIndex: pIdx, sideIndex: pIdx, hidden: false,
        timelineIndex: cIdx,
        colorIndex: Math.abs(Number(song.id) || (pIdx + cIdx)) % 5
      });
    });
  });

  // Die Startfreigabe ist Teil des gemeinsamen Spielzustands. Bei einem
  // Neuladen während der Verteilung wird sie wiederholt, danach nicht mehr.
  if (lobby.game_state?.intro_pending) {
    if (threeBoard.dataset.startDealDone === "1") return;
    threeBoard.dataset.startDealDone = "0";
    const session=resultSession(lobby);
    const starters=cardsForBoard.filter(c=>c.timelineIndex===0);
    const state={playerCount:players.length,activePlayerIndex:playerIndex,players:players.map(p=>({...p,score:1,cardsCount:1,tokens:tokensOn(lobby)?tokenBalance(lobby,p.id):null})),roundNumber:1,targetCards:lobby.game_state?.target_cards||10,phase:"normal",streaks:{},turnKey,modeLabel:GAME_MODES[getLobbyGameMode(lobby)].label};
    const ready=()=>currentView==="tablet-game" && threeBoard.isConnected && currentLobby?.status==="started" && resultSession(currentLobby)===session;
    let introRetryTimer=null,introReleaseBusy=false;
    async function releaseIntro(){
      if(!ready()||introReleaseBusy)return;
      introReleaseBusy=true;
      clearTimeout(introRetryTimer);introRetryTimer=null;
      try {
        const {data:latest,error:readError}=await db.from("game_lobbies").select("*").eq("code",lobby.code).single();
        if(readError)throw readError;
        if(!ready() || latest.status!=="started" || resultSession(latest)!==session)return;
        if(latest.game_state?.intro_pending){
          const {data,error}=await db.from("game_lobbies").update({game_state:{...latest.game_state,intro_pending:false}}).eq("id",latest.id).eq("status","started").eq("game_state",JSON.stringify(latest.game_state)).select("*");
          if(error)throw error;
          if(!data?.length)throw new Error("Startfreigabe geändert – bitte erneut versuchen.");
          if(!ready())return;
          // Realtime kann bereits einen neueren Spielzug geliefert haben.
          if(currentLobby.game_state?.intro_pending)currentLobby=data[0];
        }else if(currentLobby.game_state?.intro_pending)currentLobby=latest;
        threeBoard.dataset.startDealDone="1";threeBoard.querySelector(".intro-retry")?.remove();renderTabletGame();
      }catch(error){
        console.error("Startfreigabe:",error);if(!ready())return;
        const retry=document.createElement("button");retry.className="intro-retry";retry.textContent="Verbindung prüfen · Spielstart erneut versuchen";retry.style.cssText="position:absolute;z-index:100;bottom:15%;left:50%;transform:translateX(-50%);padding:16px;background:#102538;color:white;border:1px solid #65fba9;border-radius:12px";
        threeBoard.querySelector(".intro-retry")?.remove();threeBoard.appendChild(retry);retry.onclick=()=>{retry.remove();releaseIntro();};
        introRetryTimer=setTimeout(()=>{if(ready())releaseIntro();},3500);
      }finally{introReleaseBusy=false;}
    }
    Promise.resolve().then(()=>{const intro=window.playBoardIntro?.(starters,state);animateLobbyPlayers();return intro;}).catch(error=>console.error("Spielbeginn:",error)).then(releaseIntro);
    return;
  }
  threeBoard.dataset.startDealDone="1";

  const revealPending = Boolean(currentCard?.revealed && threeBoard.dataset.lastRevealKey !== turnKey);
  // Die Datenbank enthält die gewonnene Karte bereits. Vor dem Teleport
  // wird genau diese Karte aus der visuellen Liste herausgefiltert.
  const displayCards = revealPending && currentCard.correct
    ? cardsForBoard.filter(c => !(c.playerIndex === playerIndex && c.timelineIndex === currentCard.position))
    : cardsForBoard;
  const playersWithScore = players.map((player, pIdx) => {
    const count = displayCards.filter(c => c.playerIndex === pIdx).length;
    return { ...player, name: player.name || "Spieler", score: count, cardsCount: count, tokens:tokensOn(lobby)?tokenBalance(lobby,player.id):null };
  });

  const turnTiming = window.HitsterMusicSettings?.getTurnTiming?.(lobby.game_state?.music_playback, lobby);
  const previousTurnKey = threeBoard.dataset.lastTurnKey;
  const turnChanged = previousTurnKey !== turnKey;
  const recovering=Boolean(previousTurnKey)&&threeBoard.dataset.musicAttempt!==String(lobby.game_state?.music_attempt||0);
  threeBoard.dataset.musicAttempt=String(lobby.game_state?.music_attempt||0);
  const animateTurn = turnChanged && !recovering && Boolean(previousTurnKey) &&
    lobby.status === "started" && !currentCard?.revealed && Boolean(currentCard?.song) &&
    !matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (turnChanged) {
    threeBoard.dataset.lastTurnKey = turnKey;
    threeBoard.dataset.turnStartedAt=String(performance.now());
    delete threeBoard.dataset.lastThreeCardStateKey;
    window.clearBoardGuess(turnTiming);
  }
  window.setBoardTurnState({
    playerCount: players.length,
    activePlayerIndex: playerIndex,
    players: playersWithScore,
    roundNumber: lobby.round_number || 1,
    gameCode: lobby.code || "",
    targetCards: lobby.game_state?.target_cards || 10,
    phase: lobby.game_state?.phase || "normal",
    tiebreakRound: lobby.game_state?.tiebreak_round || 1,
    tiebreakPlacement: placementLabel(lobby),
    turnKey,
    streaks: { ...(lobby.game_state?.correct_streaks || {}), ...(revealPending ? { [activePlayer.id]: Math.max(0, Number(currentCard.previous_streak) || 0) } : {}) }
  });
  const boardSyncKey = JSON.stringify([playerIndex, displayCards]);
  if (threeBoard.dataset.lastBoardSyncKey !== boardSyncKey || turnChanged) {
    threeBoard.dataset.lastBoardSyncKey = boardSyncKey;
    window.setBoardCards(displayCards, playerIndex, players.length);
  }

  if (!currentCard?.song) return;
  if (animateTurn) {
    window.announceBoardTurn?.();
    const board = threeBoard;
    board.dataset.turnTransitionKey = turnKey;
    setTimeout(() => {
      if (board.dataset.turnTransitionKey !== turnKey) return;
      delete board.dataset.turnTransitionKey;
      if (!board.isConnected || currentView !== "tablet-game" || currentPlayer ||
          getBoardTurnKey(currentLobby) !== turnKey) return;
      // Auch frühe Lückenauswahl/Auflösung wird mit dem neuesten Stand gerendert.
      renderTabletGame();
    }, turnTiming?.centerDelay ?? TURN_CENTER_ENTRY_DELAY);
    return;
  }
  if(!currentCard.revealed && lobby.game_state?.pause && !pauseActive(lobby)){
    // Erst pausieren, wenn die nächste Titelanforderung nicht mehr im Übergang hängt.
    const wait=Math.max(0,4000-(performance.now()-Number(threeBoard.dataset.turnStartedAt||0)));
    if(wait>0){if(!threeBoard.pauseTimer)threeBoard.pauseTimer=setTimeout(()=>{threeBoard.pauseTimer=null;if(threeBoard.isConnected&&currentView==='tablet-game')renderTabletGame();},wait);}
    else{void activateBoardPause(lobby); if(!threeBoard.pauseTimer)threeBoard.pauseTimer=setTimeout(()=>{threeBoard.pauseTimer=null;if(threeBoard.isConnected&&currentView==='tablet-game')renderTabletGame();},1000);}
  }
  if (revealPending) {
    threeBoard.dataset.revealInProgress = "1";
    window.placeGuessCardInSlot(currentCard.position, currentCard.song);
    window.resolvePlacedCard(Boolean(currentCard.correct), currentCard.song, () => {
      threeBoard.dataset.lastRevealKey = turnKey;
      delete threeBoard.dataset.revealInProgress;
      renderTabletGame();
    }, cardsForBoard, ["window","helper"].includes(lobby.game_state?.music_playback) && lobby.status === "started"
      ? () => {
          if (!threeBoard.isConnected || getBoardTurnKey(currentLobby) !== turnKey ||
              currentLobby?.status !== "started" || !currentLobby.current_card?.revealed ||
              voteOpen(currentLobby) || pauseActive(currentLobby)) return false;
          return window.HitsterMusicSettings?.endTurnPlayback?.(currentLobby);
        }
      : null, lobby.game_state?.music_playback === "window" && lobby.status === "started"
      ? () => {
          if (!threeBoard.isConnected || getBoardTurnKey(currentLobby) !== turnKey) return null;
          return window.HitsterMusicSettings?.beginWindowRevealFade?.(currentLobby);
        } : null, () => waitForTokenVote(threeBoard,turnKey,resultSession(lobby)));
    return;
  }
  if (currentCard.revealed) {
    scheduleAutomaticNextTurn(threeBoard, turnKey);
    return;
  }
  const stateKey = JSON.stringify([turnKey, currentCard.position]);
  if (threeBoard.dataset.lastThreeCardStateKey === stateKey) return;
  threeBoard.dataset.lastThreeCardStateKey = stateKey;
  if (Number.isInteger(currentCard.position)) {
    window.placeGuessCardInSlot(currentCard.position, currentCard.song);
  } else {
    window.showGuessCardOnTable(currentCard.song);
  }
}



// ==========================================
// SPIELENDE – RANGLISTE UND RÜCKKEHR ZUR LOBBY
// ==========================================
function resultSession(lobby) {
  return String(lobby.game_state?.round_session || lobby.id || lobby.code);
}
function resultRanking(lobby) {
  const saved = lobby.game_state?.ranking;
  const rows = Array.isArray(saved) && saved.length ? saved : (lobby.players || []).map(p => ({player_id:p.id,name:p.name,cards:(lobby.timelines?.[p.id] || []).length}));
  const normalized=rows.map(p=>({...p,cards:Math.max(0,Number(p.cards)||0)}));
  if(normalized.every(p=>Number.isInteger(p.place)&&p.place>=1)&&new Set(normalized.map(p=>p.place)).size===normalized.length)
    return normalized.sort((a,b)=>a.place-b.place);
  normalized.sort((a,b)=>b.cards-a.cards);
  return normalized.map(p=>({...p,place:normalized.findIndex(q=>q.cards===p.cards)+1}));
}
function resultScoreText(p,quiz){
  const base=p?.regular_cards??p?.cards??0, extra=p?.tiebreak_points||0;
  return base+" "+(quiz?"Punkte":"Karten")+(extra?" (+"+extra+")":"");
}
function placementLabel(lobby){
  const info=window.MixModesCore.placementInfo(lobby.game_state?.placement_groups);
  return info?"Platz "+info.start+"–"+info.end:"";
}
function resultChoices(lobby) { return lobby.game_state?.result_choices || {}; }
function resultReturnRequested(lobby) {
  const players = lobby.players || [];
  const host = players.find(p => p.isHost) || players[0];
  return !host || ["again", "leave"].includes(resultChoices(lobby)[host.id]);
}
function ensureResultStyles() {
  if (document.getElementById("hitster-result-styles")) return;
  const style = document.createElement("style");
  style.id = "hitster-result-styles";
  style.textContent = `
    .hr-screen{position:relative;isolation:isolate;width:100%;height:100dvh;min-height:0;box-sizing:border-box;overflow:auto;display:flex;flex-direction:column;align-items:center;padding:clamp(16px,3vw,40px);gap:clamp(10px,1.8vh,22px);color:#f7f7fb;text-align:center;background:radial-gradient(ellipse at 50% 10%,#38351f,#0a1422 66%);font-family:Arial,Helvetica,sans-serif}
    .hr-screen *{box-sizing:border-box}.hr-kicker{font-size:clamp(11px,1.4vw,16px);letter-spacing:.25em;color:#b8f36b;font-weight:800;margin:0}.hr-title{font-size:clamp(30px,5vw,62px);line-height:1.04;margin:0;text-shadow:0 6px 24px #0006;animation:hr-in .7s both}.hr-winner{font-size:clamp(19px,2.7vw,34px);font-weight:800;color:#f8df9b;margin:0;animation:hr-in .65s .3s both;overflow-wrap:anywhere;max-width:100%}.hr-list{width:min(960px,100%);display:flex;flex-direction:column;gap:clamp(6px,1vh,12px);margin:0 auto}.hr-row{position:relative;display:grid;grid-template-columns:clamp(35px,5vw,64px) minmax(0,1fr) clamp(72px,12vw,125px);gap:clamp(8px,2vw,24px);align-items:center;padding:clamp(8px,1.35vh,16px) clamp(12px,2vw,24px);border:1px solid #536080;background:#20283eea;border-radius:16px;text-align:left;animation:hr-in .65s var(--delay) both}.hr-row.hr-first{border-color:#f6db86;background:linear-gradient(110deg,#3b382e,#293443);box-shadow:0 0 25px #e6c46b25}.hr-rank{font-size:clamp(19px,3vw,36px);font-weight:900;color:#b7c1d9;text-align:center}.hr-first .hr-rank{color:#f8df9b}.hr-name{font-size:clamp(14px,2vw,24px);font-weight:800;overflow-wrap:anywhere;margin-bottom:6px}.hr-bar{height:clamp(6px,1vh,12px);border-radius:20px;background:#0e1426;overflow:hidden}.hr-fill{display:block;width:var(--score);height:100%;transform-origin:left;border-radius:20px;background:linear-gradient(90deg,#4fa89a,#b8f36b);animation:hr-grow 1.15s calc(var(--delay) + .25s) both}.hr-first .hr-fill{background:linear-gradient(90deg,#e1a949,#ffe6a5)}.hr-score{text-align:right;font-size:clamp(18px,3vw,34px);font-weight:900;line-height:1}.hr-score small{display:block;font-size:clamp(10px,1.2vw,13px);font-weight:400;color:#bbc4d7;margin-top:4px}.hr-footer{color:#c3cbe0;font-size:clamp(12px,1.6vw,16px);margin:0 0 6px}.hr-phone-actions{display:grid;gap:12px;margin:20px 0}.hr-phone-actions button{width:100%}.hr-phone-note{color:#b8f36b;font-size:14px;min-height:2em}.hr-screen.hr-many .hr-row{padding-block:7px;gap:10px}.hr-screen.hr-many .hr-title{font-size:clamp(26px,4vw,48px)}.hr-screen.hr-many .hr-winner{font-size:clamp(16px,2.5vw,28px)}
    @keyframes hr-in{from{opacity:0;transform:translateY(22px) scale(.98)}to{opacity:1;transform:translateY(0) scale(1)}}@keyframes hr-grow{from{transform:scaleX(0)}to{transform:scaleX(1)}}
    body:has(.hr-podium-screen){margin:0;padding:0;overflow:hidden}#app:has(.hr-podium-screen){position:fixed;inset:0;width:100%;height:100dvh;min-height:0;max-width:none;max-height:none;margin:0;padding:0;overflow:hidden;border:0;border-radius:0;box-shadow:none}.hr-podium-screen{overflow:hidden;padding:clamp(7px,2vh,22px) clamp(10px,4vw,48px);gap:clamp(4px,1.2vh,14px);background:radial-gradient(ellipse at 50% 63%,#593923,#1d1b25 50%,#080d17 85%);height:100dvh;justify-content:center}.hr-head{flex:0 0 auto;z-index:1;max-width:100%;min-width:0}.hr-podium-screen .hr-kicker{color:#cba68b;font-size:clamp(9px,1.4vh,15px)}.hr-podium-screen .hr-title{color:#ffca90;font-size:clamp(23px,6vh,60px);letter-spacing:.13em;margin:4px 0;text-shadow:0 0 25px #e6aa6555}.hr-podium-screen .hr-winner{font-size:clamp(12px,2.7vh,28px);line-height:1.15;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}.hr-halo{position:absolute;z-index:-1;top:50%;left:50%;width:min(60vw,72vh);aspect-ratio:1;border:1px solid #dda66d55;border-radius:50%;transform:translate(-50%,-50%);box-shadow:0 0 45px #dc8c5933,inset 0 0 40px #dc8c5922;animation:hr-halo 5s ease-in-out infinite alternate}.hr-halo:after{content:'';position:absolute;inset:-9%;border:1px dashed #dda66d44;border-radius:50%}.hr-podium{display:flex;align-items:flex-end;justify-content:center;flex:1 1 0;min-height:0;width:min(760px,100%);gap:clamp(6px,2vw,24px);z-index:1}.hr-place{height:100%;flex:1;min-width:0;max-width:235px;display:flex;flex-direction:column;justify-content:flex-end;align-items:stretch;--accent:#bc8e75;--base:#59403a;--height:27%}.hr-place-1{--accent:#ffca90;--base:#875331;--height:49%}.hr-place-2{--accent:#bccbdb;--base:#394757;--height:36%}.hr-person{display:grid;gap:3px;margin-bottom:clamp(4px,1.5vh,16px);min-height:0;animation:hr-in .7s calc(var(--delay) + .25s) both}.hr-person strong{font-size:clamp(12px,2.6vh,28px);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--accent)}.hr-person small{font-size:clamp(10px,1.7vh,16px);color:#c3cbe0}.hr-crown{font-size:clamp(16px,4vh,42px);line-height:1;color:#ffca90;filter:drop-shadow(0 0 9px #dc8c59)}.hr-block{height:var(--height);flex:none;min-height:22px;border:1px solid var(--accent);border-radius:8px 8px 0 0;display:grid;place-items:center;background:linear-gradient(130deg,var(--base),#171c28);box-shadow:0 0 22px #dc8c5922;transform-origin:bottom;animation:hr-rise .8s var(--delay) both}.hr-block b{font-size:clamp(20px,7vh,70px);line-height:1;color:var(--accent)}.hr-rest{width:min(900px,100%);display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:clamp(3px,.7vh,8px);flex:none;animation:hr-in .6s 2.6s both}.hr-rest-row{display:flex;align-items:center;text-align:left;gap:8px;min-width:0;border:1px solid #685045;background:#201e29;border-radius:6px;padding:clamp(3px,.9vh,10px) 9px;font-size:clamp(10px,1.9vh,16px)}.hr-rest-row b{color:#d7ad8a}.hr-rest-row span{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.hr-rest-row strong{white-space:nowrap;font-size:.9em}.hr-podium-screen .hr-footer{flex:none;font-size:clamp(9px,1.5vh,14px);line-height:1.15;margin:0;max-width:100%}@keyframes hr-rise{from{transform:scaleY(0);opacity:0}to{transform:scaleY(1);opacity:1}}@keyframes hr-halo{to{box-shadow:0 0 65px #dc8c5966,inset 0 0 50px #dc8c5944}}@media(max-height:400px){.hr-podium-screen .hr-winner{font-size:12px}.hr-person{gap:1px;margin-bottom:3px}.hr-crown{font-size:15px}.hr-rest-row{padding-block:3px}.hr-podium-screen .hr-title{margin:0}}
    @media(prefers-reduced-motion:reduce){.hr-screen *{animation:none!important}}
  `;
  document.head.appendChild(style);
  window.HitsterCardQR?.raiseTheme?.();
}
function renderGameResults(lobby) {
  ensureResultStyles();
  const session = resultSession(lobby);
  let screen = document.querySelector("#hitster-results");
  const ranking = resultRanking(lobby);
  if (!screen || screen.dataset.session !== session) {
    const winners = ranking.filter(p => p.place === 1);
    const max = Math.max(1, Number(lobby.game_state?.target_cards) || 0, ...ranking.map(p => p.cards));
    const winnerText = winners.length > 1 ? "Gleichstand: " + winners.map(p => p.name).join(" & ") : winners.length ? winners[0].name + " gewinnt!" : "Spiel beendet!";
    const places=ranking;
    const podium=places.slice(0,3).sort((a,b)=>{const order={2:0,1:1,3:2};return (order[a.place]??3)-(order[b.place]??3);});
    const remaining=places.slice(3);
    app.innerHTML = `<section id="hitster-results" class="hr-screen hr-podium-screen" aria-label="Endergebnis">
      <div class="hr-halo" aria-hidden="true"></div><header class="hr-head"><p class="hr-kicker">SPIEL BEENDET</p><h1 class="hr-title">${winners.length>1?'Gleichstand':'SIEGER'}</h1><p class="hr-winner">${escapeHtml(winnerText)}</p></header>
      <div class="hr-podium">${podium.map(p=>`<div class="hr-place hr-place-${Math.min(3,p.place)}" style="--delay:${p.place===1?1.8:p.place===2?1:.2}s"><div class="hr-person">${p.place===1?'<span class="hr-crown" aria-hidden="true">♛</span>':''}<strong>${escapeHtml(p.name)}</strong><small>${resultScoreText(p,Boolean(lobby.game_state?.quiz))}</small></div><div class="hr-block"><b>${p.place}</b></div></div>`).join('')}</div>
      ${remaining.length?`<div class="hr-rest">${remaining.map(p=>`<div class="hr-rest-row"><b>${p.place}.</b><span>${escapeHtml(p.name)}</span><strong>${resultScoreText(p,Boolean(lobby.game_state?.quiz))}</strong></div>`).join('')}</div>`:''}
      <p class="hr-footer" id="hr-footer" role="status"></p>
    </section>`;
    screen = document.querySelector("#hitster-results");
    screen.dataset.session = session;
    screen.dataset.shownAt = String(Date.now());
    if (!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      screen.querySelectorAll("[data-result-score]").forEach((el,i) => {
        const end = Number(el.dataset.resultScore);
        el.textContent = "0";
        setTimeout(() => {
          const began = performance.now();
          function tick(now) {
            if (!el.isConnected) return;
            const progress = Math.min(1,(now-began)/1150);
            el.textContent = String(Math.round(end*(1-Math.pow(1-progress,3))));
            if (progress < 1) requestAnimationFrame(tick);
          }
          requestAnimationFrame(tick);
        }, 950+i*220);
      });
    }
  }
  const footer = screen.querySelector("#hr-footer");
  const choices = resultChoices(lobby);
  const ready = (lobby.players || []).filter(p => choices[p.id] === "again").length;
  const leaving = (lobby.players || []).filter(p => choices[p.id] === "leave").length;
  const requested = resultReturnRequested(lobby);
  const delay = Math.max(0, RESULTS_MIN_MS - (Date.now()-Number(screen.dataset.shownAt)));
  const extraNote=lobby.game_state?.placement_lot?" · Songvorrat erschöpft: offene Plätze ausgelost.":ranking.some(p=>p.tiebreak_points>0)?" · (+) = Stechpunkte":"";
  footer.textContent = (requested ? `Zurück zur Lobby${delay > 0 ? " nach der Auswertung" : " …"}` : `${ready} möchten weiterspielen${leaving ? " · "+leaving+" verlassen die Lobby" : ""} · Der Spielleiter entscheidet am Handy.`)+extraNote;
  if (requested && !resultsTimer && !resultsResetBusy) {
    resultsTimer = setTimeout(() => {
      resultsTimer = null;
      if (currentView === "tablet-game" && currentLobby?.status === "finished" && resultSession(currentLobby) === session && document.querySelector("#hitster-results") === screen) returnToSameLobby(lobby.code, session);
    }, delay);
  }
}
async function returnToSameLobby(code, session) {
  if (resultsResetBusy) return;
  resultsResetBusy = true;
  let retry = false;
  try {
    for (let attempt=0;attempt<6;attempt++) {
      if (currentView !== "tablet-game" || currentLobby?.status !== "finished" || resultSession(currentLobby) !== session) return;
      const {data:lobby,error:readError} = await db.from("game_lobbies").select("*").eq("code",code).single();
      if (readError) throw readError;
      if (lobby.status !== "finished" || resultSession(lobby) !== session) { currentLobby=lobby; handleLobbyUpdate(code,lobby); return; }
      if (!resultReturnRequested(lobby)) return;
      const choices = resultChoices(lobby);
      let players = (lobby.players || []).filter(p => choices[p.id] !== "leave");
      if (players.length && !players.some(p => p.isHost)) players = players.map((p,i) => ({...p,isHost:i===0}));
      const {data,error} = await db.from("game_lobbies").update({status:"waiting",players,timelines:{},current_card:null,game_deck:[],round_number:1,current_player_index:0,game_state:{recent_song_keys:getRecentSongs(lobby),music_problem_log:musicProblemLog(lobby),target_cards:lobby.game_state?.target_cards || 10,game_mode:getLobbyGameMode(lobby),tokens_enabled:lobby.game_state?.quiz?lobby.game_state.classic_tokens_enabled!==false:lobby.game_state?.tokens_enabled!==false,start_tokens:lobby.game_state?.quiz?(lobby.game_state.classic_start_tokens??2):(lobby.game_state?.start_tokens??2)}})
        .eq("id",lobby.id).eq("status","finished").eq("game_state",JSON.stringify(lobby.game_state)).eq("players",JSON.stringify(lobby.players)).select("*");
      if (error) throw error;
      if (data?.length) {
        if (currentView === "tablet-game" && currentLobby?.status === "finished" && resultSession(currentLobby) === session) { currentLobby=data[0]; handleLobbyUpdate(code,data[0]); }
        return;
      }
    }
    retry = true;
  } catch(error) { console.error(error); retry=true; }
  finally {
    resultsResetBusy=false;
    if (retry && currentView === "tablet-game" && currentLobby?.status === "finished" && resultSession(currentLobby) === session) {
      const footer=document.querySelector("#hr-footer");
      if (footer) footer.textContent="Lobby-Verbindung wird erneut versucht …";
      clearTimeout(resultsTimer);
      resultsTimer=setTimeout(()=>{resultsTimer=null;returnToSameLobby(code,session);},2000);
    }
  }
}
function renderPhoneResults(lobby) {
  ensureResultStyles();
  const me=currentPlayer;
  const choice=resultChoices(lobby)[me.id];
  const ranking=resultRanking(lobby);
  const myResult=ranking.find(p=>p.player_id===me.id);
  const rank=myResult?.place??null;
  const host=Boolean((lobby.players || []).find(p=>p.id===me.id)?.isHost);
  const session=resultSession(lobby);
  let panel=document.querySelector("#hr-phone");
  if (!panel || panel.dataset.session!==session) {
    ensurePhoneDesign();
    app.innerHTML=`<div class="hp hp-result" id="hr-phone">${phoneHeader('SPIEL BEENDET')}<div class="hp-content"><div class="hp-hero"><div class="hp-kicker">${rank===1?'Herzlichen Glückwunsch':'Endergebnis'}</div><h1>${rank!==null?rank+'. Platz':'Spiel beendet'}</h1><p>${resultScoreText(myResult,Boolean(lobby.game_state?.quiz))} · ${escapeHtml(me.name)}</p>${lobby.game_state?.placement_lot?'<p class="hp-note">Songvorrat erschöpft: offene Plätze wurden ausgelost.</p>':myResult?.tiebreak_points>0?'<p class="hp-note">(+): im Stechen erzielt</p>':""}</div><div class="hp-panel"><h2>Deine Spielstatistik</h2>${statTiles(statsFor(lobby,me.id),false,Boolean(lobby.game_state?.quiz))}</div>${profilePanel()}${host&&musicProblemLog(lobby).length?`<details class="hp-panel mp-history"><summary>Musikprobleme · Protokoll</summary>${musicProblemLog(lobby).slice(-30).reverse().map(e=>`<p><strong>${escapeHtml(e.artist)} – ${escapeHtml(e.title)}</strong><small>${e.action==="replace"?"Ersetzt":"Erneut geladen"} · ${new Date(e.at).toLocaleDateString("de-DE")}</small></p>`).join("")}</details>`:""}</div><footer class="hp-foot"><button id="hr-again" class="hp-action" type="button">Neue Runde</button><button id="hr-leave" class="hp-secondary" type="button">Lobby verlassen</button><p class="hr-phone-note hp-note" id="hr-phone-note" role="status"></p></footer></div>`;
    bindProfilePanel(app);
    panel=document.querySelector("#hr-phone"); panel.dataset.session=session;
    panel.querySelector("#hr-again").onclick=()=>saveResultChoice(lobby.code,session,"again");
    panel.querySelector("#hr-leave").onclick=()=>saveResultChoice(lobby.code,session,"leave");
  }
  panel.querySelector("#hr-again").disabled=resultChoiceBusy || choice==="again";
  panel.querySelector("#hr-leave").disabled=resultChoiceBusy;
  panel.querySelector("#hr-phone-note").textContent=choice==="again" ? (host?"Neue Runde angefordert. Die Übersicht wird noch angezeigt.":"Du bist dabei! Warte auf den Spielleiter.") : (host?"Mit „Neue Runde“ kehren alle verbleibenden Spieler nach der Auswertung zur Lobby zurück.":"Du kannst weiterspielen oder die Lobby verlassen.");
}
async function saveResultChoice(code,session,choice) {
  if (resultChoiceBusy || !currentPlayer || !["again","leave"].includes(choice)) return;
  const playerId=currentPlayer.id;
  resultChoiceBusy=true;
  const panel=document.querySelector("#hr-phone");
  if (panel) panel.querySelectorAll("button").forEach(b=>b.disabled=true);
  let failure="";
  try {
    for (let attempt=0;attempt<6;attempt++) {
      const {data:lobby,error:readError}=await db.from("game_lobbies").select("*").eq("code",code).single();
      if (readError) throw readError;
      if (lobby.status!=="finished" || resultSession(lobby)!==session) {
        if (lobby.status==="waiting" && currentPlayer?.id===playerId) {
          currentLobby=lobby;handleLobbyUpdate(code,lobby);
          if (choice==="leave" && currentPlayer?.id===playerId) await leaveLobby(code);
        }
        return;
      }
      if (!lobby.players?.some(p=>p.id===playerId)) return;
      const state={...lobby.game_state,result_choices:{...resultChoices(lobby),[playerId]:choice}};
      const {data,error}=await db.from("game_lobbies").update({game_state:state}).eq("id",lobby.id).eq("status","finished").eq("game_state",JSON.stringify(lobby.game_state)).select("*");
      if (error) throw error;
      if (!data?.length) continue;
      if (choice==="leave" && currentPlayer?.id===playerId) {
        const url=new URL(location.href);url.search="";history.replaceState({},"",url);showRemovedPage();
      } else if (currentView==="phone-game" && currentLobby?.status==="finished" && resultSession(currentLobby)===session) {
        // Realtime bleibt maßgeblich; die lokale Entscheidung sofort anzeigen.
        currentLobby={...currentLobby,game_state:{...currentLobby.game_state,result_choices:{...resultChoices(currentLobby),[playerId]:choice}}};
      }
      return;
    }
    throw new Error("Gleichzeitige Änderungen. Bitte erneut versuchen.");
  } catch(error) {console.error(error);failure=error.message || String(error);}
  finally {
    resultChoiceBusy=false;
    if (currentView==="phone-game" && currentLobby?.status==="finished" && currentPlayer) {
      renderPhoneResults(currentLobby);
      if (failure) {const note=document.querySelector("#hr-phone-note");if(note)note.textContent=failure;}
    }
  }
}

// ==========================================
// SMARTPHONE – SPIELANSICHT
// ==========================================


async function showPhoneGameScreen(code) {
  stopRealtime();
  currentView = "phone-game";
  selectedCard = false;

  app.classList.remove("startseite");
  app.classList.remove("lobby-screen");
  app.classList.add("game-screen");

  try {
    await loadLobby(code);
    renderPhoneGame();
    subscribeToLobby(code);
  } catch (error) {
    console.error(error);
    showError(error.message);
  }
}


// Alle konkurrierenden Spielaktionen verwenden einen Vergleich des bisherigen
// Karten- und Spielzustands. Bei einem Konflikt wird neu gelesen und neu geprüft.
function tokenBalance(lobby,id){return Math.max(0,Number(lobby.game_state?.token_balances?.[id])||0);}
function tokensOn(lobby){return lobby?.game_state?.tokens_enabled===true&&lobby.game_state.phase!=="tiebreak";}
function voteOpen(lobby){return tokensOn(lobby)&&lobby?.current_card?.token_vote?.status==='pending';}
function pauseActive(lobby){return Boolean(lobby?.game_state?.pause?.active);}
function pauseRequested(lobby){return Boolean(lobby?.game_state?.pause||lobby?.game_state?.music_problem);}
function mayResume(lobby,player){return Boolean(player&&(lobby.game_state?.pause?.by===player.id||lobby.players?.some(p=>p.id===player.id&&p.isHost)));}
function sameGame(a,b){return a&&b&&a.id===b.id&&resultSession(a)===resultSession(b);}
async function guardedWrite(lobby,patch){
  const {data,error}=await db.from('game_lobbies').update(patch).eq('id',lobby.id).eq('status','started')
    .eq('current_card',JSON.stringify(lobby.current_card)).eq('game_state',JSON.stringify(lobby.game_state)).select('*');
  if(error)throw error;
  return data?.[0]||null;
}
let phoneActionBusy=false, lastPhoneFlash=null;
async function phoneAction(action){
  if(phoneActionBusy||!currentLobby||!currentPlayer)return;
  phoneActionBusy=true;
  const initial=currentLobby, turn=getBoardTurnKey(initial), id=currentPlayer.id;
  try{
    for(let i=0;i<6;i++){
      const lobby=await loadLobby(initial.code);
      if(!sameGame(initial,lobby)||lobby.status!=='started'||!lobby.players?.some(p=>p.id===id))return;
      if(!classicTimelineComplete(lobby)&&action!=='pause'&&action!=='resume'){renderPhoneGame();return;}
      if(action!=='pause'&&action!=='resume'&&getBoardTurnKey(lobby)!==turn)return;
      const card=lobby.current_card, state={...lobby.game_state}, active=lobby.players[lobby.current_player_index||0]?.id===id;
      let patch;
      if(state.music_problem)return;
      if(action==='pause'){
        if(state.pause)return;
        state.pause={by:id,active:false};patch={game_state:state};
      }else if(action==='resume'){
        if(!state.pause||!mayResume(lobby,currentPlayer))return;
        delete state.pause;patch={game_state:state};
      }else if(pauseActive(lobby)||state.intro_pending||(pauseRequested(lobby)&&!['yes','no'].includes(action)))return;
      else if(action==='request'&&active&&tokensOn(lobby)&&card&&!card.revealed){
        patch={current_card:{...card,token_requested:!card.token_requested}};
      }else if(action==='skip'&&active&&tokensOn(lobby)&&card&&!card.revealed&&tokenBalance(lobby,id)>0){
        const deck=[...(lobby.game_deck||[])];if(!deck.length){alert('Keine weiteren Songs vorhanden.');return;}
        state.token_balances={...state.token_balances,[id]:tokenBalance(lobby,id)-1};
        bumpStat(state,id,"skipped");
        const nextSong=deck.pop();
        state.recent_song_keys=window.MixModesCore.recentHistory(getRecentSongs(lobby),[card.song,nextSong]);
        patch={game_state:state,game_deck:deck,current_card:{song:nextSong,player_id:id,position:null,revealed:false,correct:null}};
      }else if((action==='yes'||action==='no')&&voteOpen(lobby)&&card.token_vote.eligible.includes(id)&&!Object.prototype.hasOwnProperty.call(card.token_vote.votes,id)){
        const vote={...card.token_vote,votes:{...card.token_vote.votes,[id]:action==='yes'}};
        const need=Math.floor(vote.eligible.length/2)+1, yes=Object.values(vote.votes).filter(Boolean).length, remaining=vote.eligible.length-Object.keys(vote.votes).length;
        if(yes>=need){vote.status='accepted';state.token_balances={...state.token_balances,[card.player_id]:tokenBalance(lobby,card.player_id)+1};bumpStat(state,card.player_id,"earned");}
        else if(yes+remaining<need)vote.status='rejected';
        patch={current_card:{...card,token_vote:vote},game_state:state};
      }else return;
      const result=await guardedWrite(lobby,patch);
      if(result){if(sameGame(currentLobby,result)&&currentView==='phone-game'){currentLobby=result;renderPhoneGame();}return;}
    }
    alert('Spielstand hat sich geändert. Bitte erneut versuchen.');
  }catch(e){console.error(e);alert('Aktion fehlgeschlagen: '+e.message);}
  finally{phoneActionBusy=false;}
}
function musicProblemButton(lobby){
  return `<button type="button" class="hp-pause-button hp-music-problem-button" data-music-action="report" title="Musikproblem melden" aria-label="Musikproblem melden" ${window.MixModesCore.canReportMusic(lobby)?'':'disabled'}>Ton?</button>`;
}
function musicProblemMarkup(lobby,board=false){
  const issue=lobby.game_state?.music_problem;if(!issue)return "";
  const me=currentPlayer?.id, host=lobby.players.some(p=>p.id===me&&p.isHost), owner=issue.by===me||host;
  const name=escapeHtml(lobby.players.find(p=>p.id===issue.by)?.name||"Spieler");
  const compare=lobby.game_state?.quiz?.mode==="compare", requested=issue.requested;
  const button=(action,label,value="",kind="")=>`<button type="button" class="mp-action ${kind}" data-music-action="${action}" data-music-value="${value}">${label}</button>`;
  const controls=board?"":owner?`<div class="mp-actions">
      ${button("retry","↻ Erneut laden","","primary")}
      ${requested?(host?button("replace","✓ Ersatzsong freigeben","","primary"):'<p class="mp-wait">Warte auf die Freigabe des Spielleiters.</p>'):(compare?`<p>Welcher Song macht Probleme?</p><div class="mp-pair">${button("request","Song A ersetzen","a")}${button("request","Song B ersetzen","b")}</div>`:button("request","Ersatzsong anfordern","a"))}
      ${button("cancel",requested?"Abbrechen / weiterspielen":"Musik läuft · weiterspielen","","quiet")}
    </div>`:'<p class="mp-wait">Warte auf die Entscheidung.</p>';
  return `<div class="mp-overlay" role="${board?'status':'dialog'}" ${board?'':'aria-modal="true" aria-label="Musikproblem"'}><section><div class="mp-icon" aria-hidden="true">♫!</div><h2>Musikproblem</h2><p>${name} hat ein Musikproblem gemeldet.</p><small>${requested?`Ersatzsong${compare?' '+requested.toUpperCase():''} angefordert. Der Spielleiter entscheidet.`:"Wiedergabe prüfen. Der Spielstand bleibt erhalten."}</small>${board?'<small>Die Entscheidung erfolgt am Handy.</small>':controls}<small>${lobby.game_state?.quiz?'Beim erneuten Laden oder Austausch startet diese Frage von vorn.':'Bei einem Ersatzsong bleiben alle Karten und Tokens erhalten.'}</small><p class="mp-error" role="alert" hidden></p></section></div>`;
}
function bindMusicProblemEvents(root=app){
  root.querySelectorAll("[data-music-action]").forEach(b=>b.onclick=()=>void musicProblemAction(b.dataset.musicAction,b.dataset.musicValue||""));
}
function syncMusicProblemBoard(lobby,board){
  if(!board)return;
  const markup=musicProblemMarkup(lobby,true),old=board.querySelector(".mp-overlay");
  if(!markup){old?.remove();return;}
  if(old?.dataset.signature===markup)return;
  old?.remove();board.insertAdjacentHTML("beforeend",markup);
  board.querySelector(".mp-overlay").dataset.signature=markup;
}
async function musicProblemAction(action,value){
  if(phoneActionBusy||!currentPlayer||currentView!=="phone-game"||currentLobby?.status!=="started")return;
  const initial=currentLobby,core=window.MixModesCore,identity=core.musicIdentity(initial),player=currentPlayer.id;
  const expectedRequest=initial.game_state?.music_problem?.requested;
  phoneActionBusy=true;
  const busy=()=>app.querySelectorAll("[data-music-action]").forEach(b=>b.disabled=true);
  busy();
  try{
    for(let i=0;i<6;i++){
      const {data:lobby,error}=await db.from("game_lobbies").select("*").eq("id",initial.id).single();
      if(error)throw error;
      if(currentView!=="phone-game"||currentPlayer?.id!==player||!sameGame(initial,currentLobby)||!sameGame(initial,lobby))return;
      if(core.musicIdentity(currentLobby)!==identity&&core.musicIdentity(lobby)===identity){renderPhoneGame();return;}
      if(lobby.game_state?.quiz&&Number(lobby.game_state.quiz.rev)<Number(currentLobby.game_state?.quiz?.rev||0))continue;
      if(core.musicIdentity(lobby)!==identity||(action==="replace"&&lobby.game_state?.music_problem?.requested!==expectedRequest)){
        currentLobby=lobby;renderPhoneGame();return;
      }
      const patch=core.musicProblemAct(lobby,player,action,value);
      if(!patch){currentLobby=lobby;renderPhoneGame();return;}
      const result=await guardedWrite(lobby,patch);
      if(result&&currentView==="phone-game"&&sameGame(currentLobby,result)){
        // Eine bereits empfangene neuere Quiz-Revision nicht überschreiben.
        if(!result.game_state?.quiz||Number(result.game_state.quiz.rev)>=Number(currentLobby.game_state?.quiz?.rev||0))currentLobby=result;
        renderPhoneGame();return;
      }
      busy();
    }
    throw Error("Spielstand geändert. Bitte erneut versuchen.");
  }catch(error){console.warn("Musikproblem:",error);alert(error.message||"Aktion nicht bestätigt. Bitte erneut versuchen.");}
  finally{
    phoneActionBusy=false;
    if(currentView==="phone-game"&&currentLobby?.status==="started"){
      renderPhoneGame();
      app.querySelectorAll("[data-music-action]").forEach(b=>b.disabled=b.dataset.musicAction==="report"&&!core.canReportMusic(currentLobby));
    }
  }
}
function phoneTokenUI(lobby,isMyTurn,revealed){
  const card=lobby.current_card, id=currentPlayer.id, vote=card?.token_vote;
  if(!tokensOn(lobby))return "";
  if(vote?.status==='pending'){
    const eligible=vote.eligible.includes(id), voted=Object.prototype.hasOwnProperty.call(vote.votes,id);
    const yes=Object.values(vote.votes).filter(Boolean).length, no=Object.keys(vote.votes).length-yes;
    return `<section class="hp-token-vote"><strong>♫ Token-Abstimmung</strong><small>${escapeHtml(lobby.players.find(p=>p.id===card.player_id)?.name||'Spieler')} hat einen Token angefordert.</small><small>Waren Titel und Interpret richtig?</small>${eligible&&!voted?'<div class="hp-token-actions"><button data-game-action="yes">✓ Ja</button><button data-game-action="no">✕ Nein</button></div>':`<small>${voted?'Stimme abgegeben.':'Warte auf die anderen Spieler.'}</small>`}<small>${yes} Ja · ${no} Nein · ${vote.eligible.length-yes-no} offen</small></section>`;
  }
  if(vote?.status==='accepted'||vote?.status==='rejected')return `<div class="hp-token-result">${vote.status==='accepted'?'♫ +1 Token':'Kein Token'}</div>`;
  if(!isMyTurn||revealed)return '';
  return `<div class="hp-token-actions"><button data-game-action="request" aria-pressed="${Boolean(card?.token_requested)}" class="${card?.token_requested?'requested':''}">${card?.token_requested?'✓ Token angefordert':'♫ Token anfordern'}</button><button data-game-action="skip" title="Kostet 1 Token" ${tokenBalance(lobby,id)>0&&lobby.game_deck?.length?'':'disabled'}>⏭ Song überspringen</button></div>`;
}
function phonePauseUI(lobby){
  const pause=lobby.game_state?.pause;if(!pause)return '';
  const name=escapeHtml(lobby.players.find(p=>p.id===pause.by)?.name||'Spieler');
  const resume=mayResume(lobby,currentPlayer);
  if(!pause.active&&voteOpen(lobby))return `<div class="hp-pause-pending">Pause wird vorbereitet ${resume?'<button data-game-action="resume">Abbrechen</button>':''}</div>`;
  return `<div class="hp-pause-overlay"><section><div class="hp-pause-symbol">Ⅱ</div><h2>${pause.active?'Spiel pausiert':'Pause angefordert'}</h2><p>${name} ${pause.active?'hat das Spiel pausiert.':'möchte pausieren.'}</p><small>${pause.active?'Dein Spielstand bleibt erhalten.':'Der aktuelle Übergang wird noch abgeschlossen.'}</small>${resume?`<button class="hp-action" data-game-action="resume">${pause.active?'▶ Spiel fortsetzen':'Pause zurücknehmen'}</button>`:''}</section></div>`;
}
function showPhoneTimelineSync(message="Deine Karten werden erneut geladen …"){
  ensurePhoneDesign();
  const key=currentLobby?resultSession(currentLobby):"";
  let playing=app.querySelector(".hp-playing");
  if(!playing||playing.dataset.timelineSession!==key){
    app.innerHTML=`<div class="hp hp-playing" data-timeline-session="${escapeHtml(key)}">${phoneHeader("SYNCHRONISIERUNG")}<div class="hp-content"><div class="hp-status wait"><div class="hp-disc" aria-hidden="true">♫</div><div><h2>Zeitstrahl wird geladen</h2><p>Deine Karten bleiben erhalten.</p></div></div></div></div>`;
    playing=app.querySelector(".hp-playing");
  }
  const strip=playing.querySelector(".hp-timeline");
  if(strip)delete strip.dataset.phoneSignature;
  playing.querySelectorAll("button[data-game-action],.timeline-slot,#resolve-card").forEach(button=>button.disabled=true);
  let banner=playing.querySelector(".hp-timeline-sync");
  if(!banner){
    banner=document.createElement("div");banner.className="hp-timeline-sync";
    banner.innerHTML='<span role="status"></span><button type="button">Neu laden</button>';
    playing.querySelector(".hp-content")?.prepend(banner);
    banner.querySelector("button").onclick=()=>{void lobbyRefresh?.(true);};
  }
  banner.querySelector("span").textContent=message;
}
function renderPhoneGame() {
  const lobby = currentLobby;
  if (!lobby || !currentPlayer) return;
  if(window.MixModesUI.isQuiz(lobby)){window.MixModesUI.renderPhone(lobby);return;}

  const players = lobby.players || [];
  if(lobby.status==="started"&&!classicTimelineComplete(lobby)){
    showPhoneTimelineSync();
    void lobbyRefresh?.(true);return;
  }
  if(lobby.status==="started"&&!players.some(p=>p.id===currentPlayer.id)){
    showRemovedPage();return;
  }
  const timelines = lobby.timelines || {};
  const playerIndex = lobby.current_player_index || 0;
  const activePlayer = players[playerIndex];
  const isMyTurn = activePlayer && activePlayer.id === currentPlayer.id;
  const timeline = timelines[currentPlayer.id] || [];
  const currentCard = lobby.current_card;

  if (lobby.status === "finished") {
    renderPhoneResults(lobby);
    window.HitsterMusicSettings?.syncGame(lobby, currentPlayer);
    return;
  }

  if (!activePlayer) return;

  ensurePhoneDesign();
  if (lobby.game_state?.intro_pending) {
    app.innerHTML=`<div class="hp hp-playing">${phoneHeader("SPIELBEGINN",false)}<div class="hp-content"><div class="hp-status wait" role="status"><div class="hp-disc" aria-hidden="true">♫</div><div><div class="hp-kicker">Mach dich bereit</div><h2>Startkarten werden verteilt</h2><p>Schau auf die Spielzentrale. Gleich geht es los!</p></div></div></div><footer class="hp-foot"><p><span class="hp-pulse"></span> &nbsp; Warte auf den Spielbeginn</p></footer></div>`;
    return;
  }
  const oldStrip=app.querySelector('.hp-timeline');
  const oldKey=oldStrip?.dataset.turnKey, oldPosition=oldStrip?.dataset.position;
  const oldLeft=oldStrip?.scrollLeft||0, oldTop=oldStrip?.scrollTop||0;
  const oldRects=Array.from(oldStrip?.querySelectorAll('.hp-song')||[],el=>el.getBoundingClientRect());
  const key=getBoardTurnKey(lobby);
  const revealed=Boolean(currentCard?.revealed);
  const canPlace=Boolean(isMyTurn&&currentCard&&!revealed&&!lobby.game_state?.music_problem);
  const position=currentCard?.position;
  const selected=canPlace&&Number.isInteger(position)&&position>=0&&position<=timeline.length;
  const target=Number(lobby.game_state?.target_cards)||10;
  const tie=lobby.game_state?.phase==='tiebreak';
  const tag=tie?('STECHEN · '+(placementLabel(lobby)||'RUNDE '+(lobby.game_state?.tiebreak_round||1))):'RUNDE '+(lobby.round_number||1);
  const statusClass=revealed?(currentCard.correct?'good':'bad'):canPlace?'':'wait';
  const title=revealed?escapeHtml(currentCard.song.artist):canPlace?'Du bist dran':escapeHtml(activePlayer.name)+' ist am Zug';
  const detail=revealed?escapeHtml(currentCard.song.title):'';
  const help=selected?(timeline.length===0?'Erste Karte':position===0?'Vor '+timeline[0].year:position===timeline.length?'Nach '+timeline[position-1].year:'Zwischen '+timeline[position-1].year+' und '+timeline[position].year):'Wähle eine Lücke in deiner Zeitleiste.';
  const phoneSignature=JSON.stringify([currentPlayer.id,key,tag,canPlace,selected,position,statusClass,title,detail,help,target,timeline,currentCard?.token_requested,currentCard?.token_vote,tokensOn(lobby),lobby.game_state?.token_balances,lobby.game_state?.pause,lobby.game_state?.music_problem]);
  if(oldStrip && oldStrip.dataset.phoneSignature===phoneSignature){window.HitsterMusicSettings?.syncGame(lobby,currentPlayer);return;}
  app.innerHTML=`<div class="hp hp-playing" data-timeline-session="${escapeHtml(resultSession(lobby))}">${phoneHeader(tag,tie).replace('</header>',`${tokensOn(lobby)?`<span class="hp-token-count" aria-label="Tokens">♫ ${tokenBalance(lobby,currentPlayer.id)}</span>`:''}<button type="button" class="hp-pause-button" data-game-action="pause" aria-label="Spiel pausieren" ${pauseRequested(lobby)?'disabled':''}>Ⅱ</button>${musicProblemButton(lobby)}</header>`)}<div class="hp-content">
    <div class="hp-status ${statusClass} compact" role="status"><div><h2>${title}</h2>${detail?`<p>${detail}</p>`:''}</div></div>
    ${phoneTokenUI(lobby,isMyTurn,revealed)}
    <div class="hp-score"><strong>Dein Zeitstrahl</strong><span>${timeline.length} / ${target} Karten</span></div><div class="hp-bar"><i style="width:${Math.min(100,timeline.length/target*100)}%"></i></div>
    <div class="hp-timeline ${canPlace?'':'hp-waitlist'}" data-turn-key="${escapeHtml(key)}" data-position="${selected?position:''}" aria-label="Dein Zeitstrahl">${timeline.map((song,index)=>(canPlace?renderTimelineSlot(index,position,timeline):'')+renderTimelineCard(song,index)).join('')}${canPlace?renderTimelineSlot(timeline.length,position,timeline):''}</div></div>
    <footer class="hp-foot">${canPlace?`<p>${escapeHtml(help)}</p><button id="resolve-card" class="hp-action" ${selected?'':'disabled'}>Auflösen ${selected?'→':''}</button>`:`<p><span class="hp-pulse"></span> &nbsp; ${voteOpen(lobby)?'Warte auf die Token-Abstimmung.':revealed?'Der nächste Spielzug startet automatisch.':'Warte auf deinen nächsten Zug'}</p>`}</footer>${phonePauseUI(lobby)}${musicProblemMarkup(lobby)}</div>`;
  const flashKey=resultSession(lobby)+'|'+key;
  if(revealed&&isMyTurn&&lastPhoneFlash!==flashKey){lastPhoneFlash=flashKey;app.querySelector('.hp').classList.add(currentCard.correct?'hp-flash-good':'hp-flash-bad');}
  const strip=app.querySelector('.hp-timeline');
  strip.dataset.phoneSignature=phoneSignature;
  if(oldKey===key){strip.scrollLeft=oldLeft;strip.scrollTop=oldTop;}
  if(selected&&(oldKey!==key||oldPosition!==String(position)))keepPhoneSelectionVisible();
  if(selected && oldKey===key && oldPosition!==String(position) && !matchMedia('(prefers-reduced-motion: reduce)').matches){
    strip.querySelectorAll('.hp-song').forEach((el,i)=>{
      const before=oldRects[i], after=el.getBoundingClientRect();
      if(!before || !el.animate) return;
      const dx=before.x-after.x+(strip.scrollLeft-oldLeft),dy=before.y-after.y+(strip.scrollTop-oldTop);
      if(Math.abs(dx)+Math.abs(dy)>1)el.animate([{transform:`translate(${dx}px,${dy}px)`},{transform:'none'}],{duration:280,easing:'cubic-bezier(.2,.8,.2,1)'});
    });
    strip.querySelector('.hp-slot.placed')?.animate?.([{opacity:0,transform:'scale(.96)'},{opacity:1,transform:'scale(1)'}],{duration:280,easing:'ease-out'});
  }
  attachPhoneGameEvents(lobby);
  bindMusicProblemEvents();
  window.HitsterMusicSettings?.syncGame(lobby,currentPlayer);
}

function renderTimelineCard(song,index){
  // Der Spotify-QR-Code ist Zusatzinformation. Fehler beim Erzeugen dürfen nie
  // die Jahreszahl, den Titel oder den gesamten Zeitstrahl verschwinden lassen.
  let cover='<div class="hp-cover hitster-qr-missing" aria-label="Spotify-QR-Code nicht verfügbar"><span>♫</span></div>';
  try{cover=window.HitsterCardQR?.markup?.(song,"hp-cover")||cover;}
  catch(error){console.warn("QR-Code konnte nicht erstellt werden:",error);}
  return `<article class="hp-song"><div class="hp-year">${escapeHtml(song.year)}</div>${cover}<div class="hp-details"><div class="hp-artist">${escapeHtml(song.artist)}</div><div class="hp-title">${escapeHtml(song.title)}</div></div></article>`;
}
function renderTimelineSlot(position,selectedPosition,timeline){
  const placed=selectedPosition===position;
  const label=timeline.length===0?'Erste Karte':position===0?'Vor '+timeline[0].year:position===timeline.length?'Nach '+timeline[position-1].year:'Zwischen '+timeline[position-1].year+' und '+timeline[position].year;
  const content=placed?`<span class="hp-copper-disc" aria-hidden="true"><i>♫</i></span><span class="hp-slot-copy"><strong>Unbekannter Song</strong><small>Hier einordnen</small></span><span class="hp-slot-confirm" aria-hidden="true">✓</span>`:`<span class="hp-gap-mark" aria-hidden="true"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="m5 7 5 5 5-5"/></svg></span>`;
  return `<button type="button" class="timeline-slot hp-slot ${placed?'placed':''}" data-position="${position}" aria-label="${escapeHtml(label)}" aria-pressed="${placed}">${content}</button>`;
}


// ==========================================
// SMARTPHONE – KARTE VERSCHIEBEN
// ==========================================

function attachPhoneGameEvents(lobby) {
  app.querySelectorAll('[data-game-action]').forEach(button=>button.onclick=()=>phoneAction(button.dataset.gameAction));
  // Gewünschte Lücke direkt auswählen
  document.querySelectorAll(".timeline-slot").forEach(slot => {
    slot.addEventListener("click", () => {
      placeCardAt(Number(slot.dataset.position));
    });
  });

  // Karte auflösen
  const resolveButton = document.querySelector("#resolve-card");

  if (resolveButton) {
    resolveButton.addEventListener("click", resolveCard);
  }

}

async function placeCardAt(position) {
  if(phoneActionBusy||!currentLobby||!currentPlayer||pauseRequested(currentLobby))return;
  phoneActionBusy=true;
  const initial=currentLobby, key=getBoardTurnKey(initial);
  try{
    for(let i=0;i<5;i++){
      const lobby=await loadLobby(initial.code),card=lobby.current_card;
      if(!sameGame(initial,lobby)||lobby.status!=='started'||pauseRequested(lobby)||lobby.game_state?.intro_pending||getBoardTurnKey(lobby)!==key||lobby.players[lobby.current_player_index||0]?.id!==currentPlayer.id||!card||card.revealed)return;
      if(!classicTimelineComplete(lobby)){renderPhoneGame();return;}
      if(!Number.isInteger(position)||position<0||position>lobby.timelines[currentPlayer.id].length)return;
      const updated=await guardedWrite(lobby,{current_card:{...card,position}});
      if(updated){currentLobby=updated;renderPhoneGame();return;}
    }
  }catch(e){console.error(e);alert('Die Position konnte nicht gespeichert werden.');}
  finally{phoneActionBusy=false;}
}

// ==========================================
// KARTE AUFLÖSEN UND PRÜFEN
// ==========================================


async function resolveCard() {
  if (!currentPlayer || !currentLobby || phoneActionBusy || pauseRequested(currentLobby)) return;
  phoneActionBusy=true;
  const expected=getBoardTurnKey(currentLobby), initial=currentLobby;
  try {
    const lobby = await loadLobby(currentLobby.code);
    if (!sameGame(initial,lobby)||lobby.status!=='started'||getBoardTurnKey(lobby)!==expected||lobby.game_state?.intro_pending||pauseRequested(lobby)) return;
    const players = lobby.players || [];
    const playerIndex = lobby.current_player_index || 0;
    const activePlayer = players[playerIndex];
    const card = lobby.current_card;

    if (!activePlayer || activePlayer.id !== currentPlayer.id) {
      return;
    }

    if (!card || card.position === null || card.revealed) {
      return;
    }

    if(!classicTimelineComplete(lobby)){renderPhoneGame();return;}
    const timelines = { ...lobby.timelines };
    const timeline = [...timelines[currentPlayer.id]];
    const position = card.position;
    if(!Number.isInteger(position)||position<0||position>timeline.length){renderPhoneGame();return;}
    const year = Number(card.song.year);

    const previousSong = position > 0
      ? timeline[position - 1]
      : null;

    const nextSong = position < timeline.length
      ? timeline[position]
      : null;

    const afterPrevious =
      !previousSong || year >= Number(previousSong.year);

    const beforeNext =
      !nextSong || year <= Number(nextSong.year);

    const correct = afterPrevious && beforeNext;

    // Richtige Karte in die Zeitleiste aufnehmen
    if (correct) {
      timeline.splice(position, 0, card.song);
      timelines[currentPlayer.id] = timeline;
    }

    const updatedCard = {
      ...card,
      revealed: true,
      correct
    };

    const gameState = {
      ...(lobby.game_state || {})
    };

    bumpStat(gameState,currentPlayer.id,correct?"correct":"wrong");
    const previousStreak = Math.max(0,Number(gameState.correct_streaks?.[currentPlayer.id]) || 0);
    gameState.correct_streaks = { ...(gameState.correct_streaks || {}), [currentPlayer.id]: correct ? previousStreak+1 : 0 };
    updatedCard.previous_streak = previousStreak;
    if(gameState.phase==="tiebreak"){
      delete updatedCard.token_requested;
      delete updatedCard.token_vote;
    }
    if(correct&&tokensOn(lobby)&&card.token_requested){
      const eligible=players.filter(p=>p.id!==currentPlayer.id).map(p=>p.id);
      updatedCard.token_vote={eligible,votes:{},status:eligible.length?'pending':'rejected'};
    }
    const targetCards = Number(gameState.target_cards || 10);

    // ------------------------------------------
    // ERREICHT EIN SPIELER ALS ERSTER DIE ZIELZAHL?
    // ------------------------------------------

    if (
      correct &&
      gameState.phase === "normal" &&
      timeline.length >= targetCards
    ) {
      const remainingPlayers = [];

      // Nur Spieler NACH dem aktuellen Spieler berücksichtigen.
      // Kein Zurückspringen zum Anfang der Spielerliste!
      for (let i = playerIndex + 1; i < players.length; i++) {
        remainingPlayers.push(players[i].id);
      }

      gameState.first_target_player = currentPlayer.id;

      // Letzte reguläre Runde vollständig abschließen, auch wenn der
      // erste Zielspieler bereits als Letzter an der Reihe war.
      gameState.phase = "finishing";
      gameState.finishing_players = remainingPlayers;
      gameState.tiebreak_players = [];
      gameState.tiebreak_round = 0;
      delete gameState.finish_after_reveal;
      if(!await guardedWrite(lobby,{timelines,current_card:updatedCard,game_state:gameState}))throw new Error('Spielstand geändert. Bitte erneut auflösen.');
      return;
    }

    // ------------------------------------------
    // NORMALE AUFLÖSUNG
    // ------------------------------------------

    if(!await guardedWrite(lobby,{timelines,current_card:updatedCard,game_state:gameState}))throw new Error('Spielstand geändert. Bitte erneut auflösen.');

  } catch (error) {
    console.error(error);
    alert("Die Karte konnte nicht aufgelöst werden: " + error.message);
  } finally {phoneActionBusy=false;}
}


// ==========================================
// NÄCHSTER SPIELER
// ==========================================


function getBoardTurnKey(lobby) {
  const song = lobby?.current_card?.song;
  return JSON.stringify([lobby?.id || lobby?.code, lobby?.round_number || 1,
    lobby?.current_player_index || 0, song?.id ?? song?.spotifyId ?? song?.title ?? null,lobby?.game_state?.music_attempt||0]);
}

// Nur die Spielzentrale startet den nächsten Zug – regulär nach vollständiger Animation.
function scheduleAutomaticNextTurn(board, turnKey) {
  if (currentLobby?.status !== "started" || voteOpen(currentLobby) || pauseActive(currentLobby) || !currentLobby?.current_card?.revealed ||
      board.dataset.lastRevealKey !== turnKey || board.dataset.autoNextTurnKey === turnKey) return;
  board.dataset.autoNextTurnKey = turnKey;

  function isStillCurrent() {
    return currentView === "tablet-game" && !currentPlayer &&
      document.querySelector("#three-board") === board &&
      currentLobby?.status === "started" && currentLobby?.current_card?.revealed &&
      getBoardTurnKey(currentLobby) === turnKey;
  }

  async function advance(attempt = 1) {
    if (!isStillCurrent()) return;
    if(voteOpen(currentLobby)||pauseActive(currentLobby)){delete board.dataset.autoNextTurnKey;return;}
    const ok = await nextTurn(turnKey);
    if (ok === false && isStillCurrent()) {
      // Nach einem Netzwerkfehler automatisch erneut versuchen. nextTurn
      // liest und prüft den vollständigen Stand vor jedem Schreibversuch;
      // dadurch kann derselbe Zug nicht versehentlich doppelt weitergehen.
      void lobbyRefresh?.(false);
      if(attempt>=3)connectionNotice("Spielerwechsel wird erneut versucht …");
      setTimeout(() => advance(attempt + 1),Math.min(8000,2000+attempt*1000));
    }
  }

  setTimeout(advance, AUTO_NEXT_TURN_DELAY);
}

async function nextTurn(expectedTurnKey) {
  if (currentView !== "tablet-game" || currentPlayer || !currentLobby ||
      currentLobby.status !== "started" || !currentLobby.current_card?.revealed ||
      getBoardTurnKey(currentLobby) !== expectedTurnKey || voteOpen(currentLobby) || pauseActive(currentLobby)) return;

  try {
    const code = currentLobby.code;
    const { data: lobby, error: loadError } = await db.from("game_lobbies")
      .select("*").eq("code", code).single();
    if (loadError) throw loadError;
    if (!lobby || lobby.status !== "started" || !lobby.current_card?.revealed ||
        getBoardTurnKey(lobby) !== expectedTurnKey || currentView !== "tablet-game" ||
        currentPlayer || getBoardTurnKey(currentLobby) !== expectedTurnKey) {
      void lobbyRefresh?.(false);
      return;
    }
    if(voteOpen(lobby)||pauseActive(lobby)){
      const board=document.querySelector("#three-board");
      if(board?.dataset.autoNextTurnKey===expectedTurnKey)delete board.dataset.autoNextTurnKey;
      void lobbyRefresh?.(false);
      return;
    }
    const players = lobby.players || [];
    const deck = [...(lobby.game_deck || [])];
    const timelines = lobby.timelines || {};
    const gameState = { ...(lobby.game_state || {}) };

    if (!lobby.current_card || !lobby.current_card.revealed) {
      throw new Error("Die aktuelle Karte muss zuerst aufgelöst werden.");
    }

    const oldIndex = lobby.current_player_index || 0;
    const currentPlayerId = players[oldIndex]?.id;

    const core=window.MixModesCore;
    const scores=Object.fromEntries(players.map(p=>[p.id,(timelines[p.id]||[]).length]));
    const allIds=players.map(p=>p.id);
    // Diese Platzierungsgruppen bleiben unabhängig von den späteren Karten
    // anderer Gruppen bestehen. Jeder Block wird vollständig ausgespielt.
    function initPlacements(){
      gameState.placement_base_scores={...scores};
      gameState.placement_groups=core.placementGroups(allIds,scores);
      gameState.tiebreak_round=0;
    }
    async function finishGame(){
      if(!Array.isArray(gameState.placement_groups))initPlacements();
      // Sonderfall: kompletter Songvorrat reicht nicht mehr für ein faires
      // Stechen. Nur noch offene Gleichstände werden dann ausgelost.
      if(core.placementInfo(gameState.placement_groups)){
        gameState.placement_groups=core.lotPlacements(gameState.placement_groups);
        gameState.placement_lot=true;
      }
      const ranking=core.finalRanking(players,gameState.placement_groups,scores,gameState.placement_base_scores);
      gameState.phase="finished";
      delete gameState.pause;
      delete gameState.finish_after_reveal;
      gameState.ranking=ranking;
      gameState.winners=ranking.slice(0,1).map(p=>p.player_id);
      gameState.finishing_players=[];
      gameState.tiebreak_players=[];
      const {data,error}=await db.from("game_lobbies").update({status:"finished",current_card:null,game_state:gameState})
        .eq("code",lobby.code).eq("status","started").eq("current_card",JSON.stringify(lobby.current_card)).eq("game_state",JSON.stringify(lobby.game_state)).select("id");
      if(error)throw error;
      if(!data?.length)throw new Error("Spielstand wurde gleichzeitig geändert.");
      void lobbyRefresh?.(false);
    }
    function orderPlayersAfter(index,eligibleIds){
      const ordered=[];
      for(let i=1;i<=players.length;i++){
        const player=players[(index+i)%players.length];
        if(player&&eligibleIds.includes(player.id))ordered.push(player.id);
      }
      return ordered;
    }
    let nextPlayerId=null,newRound=lobby.round_number||1;
    function beginPlacementRound(){
      const group=core.placementInfo(gameState.placement_groups);
      if(!group||deck.length<group.ids.length)return null;
      gameState.phase="tiebreak";
      gameState.tiebreak_round=(gameState.tiebreak_round||0)+1;
      gameState.tiebreak_players=orderPlayersAfter(oldIndex,group.ids);
      return gameState.tiebreak_players[0];
    }
    if(gameState.phase==="normal"||!gameState.phase){
      const n=(oldIndex+1)%players.length;
      nextPlayerId=players[n]?.id;
      if(n===0)newRound++;
    }else if(gameState.phase==="finishing"){
      delete gameState.finish_after_reveal;
      const remaining=(gameState.finishing_players||[]).filter(id=>id!==currentPlayerId);
      gameState.finishing_players=remaining;
      if(remaining.length)nextPlayerId=remaining[0];
      else{initPlacements();nextPlayerId=beginPlacementRound();}
    }else if(gameState.phase==="tiebreak"){
      // Bei einem alten, vor diesem Update gestarteten Spiel die Gruppen
      // nach Abschluss des alten Stechduells initialisieren.
      const remaining=(gameState.tiebreak_players||[]).filter(id=>id!==currentPlayerId);
      gameState.tiebreak_players=remaining;
      if(remaining.length)nextPlayerId=remaining[0];
      else{
        if(!Array.isArray(gameState.placement_groups))initPlacements();
        else gameState.placement_groups=core.splitPlacementGroup(gameState.placement_groups,scores);
        nextPlayerId=beginPlacementRound();
      }
    }
    if(!nextPlayerId||!deck.length){await finishGame();return;}

    const nextIndex = players.findIndex(
      player => player.id === nextPlayerId
    );

    if (nextIndex === -1) {
      throw new Error("Der nächste Spieler wurde nicht gefunden.");
    }

    const nextCard = deck.pop();
    gameState.recent_song_keys=window.MixModesCore.recentHistory(getRecentSongs(lobby),[lobby.current_card.song,nextCard]);

    const currentCard = {
      song: nextCard,
      player_id: nextPlayerId,
      position: null,
      revealed: false,
      correct: null
    };

    const { data,error } = await db
      .from("game_lobbies")
      .update({
        current_player_index: nextIndex,
        round_number: newRound,
        game_deck: deck,
        current_card: currentCard,
        game_state: gameState
      })
      .eq("code", lobby.code)
        .eq("status", "started")
        .eq("current_card", JSON.stringify(lobby.current_card)).eq("game_state",JSON.stringify(lobby.game_state)).select("id");

    if (error) throw error;
      if(!data?.length)throw new Error("Spielstand wurde gleichzeitig geändert.");
    void lobbyRefresh?.(false);

  } catch (error) {
    console.error(error);
    return false;
  }
}



// ==========================================
// LOBBY VERLASSEN
// ==========================================

async function leaveLobby(code) {
  if (!currentPlayer || !currentLobby) return;

  try {
    const lobby = await loadLobby(code);
    if (lobby.status !== "waiting") throw new Error("Die neue Runde hat bereits begonnen.");

    let players = (lobby.players || []).filter(
      player => player.id !== currentPlayer.id
    );

    if (players.length > 0 && !players.some(player => player.isHost)) {
      players = players.map((player, index) => ({
        ...player,
        isHost: index === 0
      }));
    }

    const { data, error } = await db
      .from("game_lobbies")
      .update({ players })
      .eq("id", lobby.id).eq("status", "waiting").eq("players", JSON.stringify(lobby.players || [])).select("id");

    if (error) throw error;
    if (!data?.length) throw new Error("Die Lobby wurde gerade geändert. Bitte erneut versuchen.");

    const url = new URL(location.href);
    url.search = "";
    history.pushState({}, "", url);

    showStartseite();

  } catch (error) {
    console.error(error);
    alert("Die Lobby konnte nicht verlassen werden: " + error.message);
  }
}


// ==========================================
// SPIELER WURDE ENTFERNT
// ==========================================

function showRemovedPage() {
  stopRealtime();

  currentPlayer = null;
  currentLobby = null;
  currentView = "removed";
  app.classList.add("startseite");

 document.body.classList.remove("board-active");
  app.classList.remove("lobby-screen");
  app.classList.remove("game-screen");

  app.innerHTML = `
    <div class="logo">♫</div>
    <h1>Lobby verlassen</h1>
    <p class="beschreibung">
      Du bist nicht mehr Teil dieser Spielrunde.
    </p>
    <button id="back-home">Zur Startseite</button>
  `;

  document.querySelector("#back-home")
    .addEventListener("click", showStartseite);
}


// ==========================================
// SEITE ANHAND DER URL ÖFFNEN
// ==========================================


async function openJoinLink(code) {
  try {
    const lobby = await loadLobby(code);
    const playerId = getPlayerId();

    const existingPlayer = (lobby.players || []).find(
      player => player.id === playerId
    );

    if (existingPlayer && lobby.status === "waiting") {
      currentPlayer = existingPlayer;
      showJoinedPage(code);
    } else if (existingPlayer && (lobby.status === "started" || lobby.status === "finished")) {
      if (lobby.status === "finished" && resultChoices(lobby)[existingPlayer.id] === "leave") { showRemovedPage(); return; }
      currentPlayer = existingPlayer;
      showPhoneGameScreen(code);
    } else {
      showJoinPage(code);
    }
  } catch (error) {
    console.error(error);
    showError(error.message);
  }
}

function initializeApp() {
  const params = new URLSearchParams(location.search);

  const hostCode = params.get("host");
  const joinCode = params.get("join");

  if (hostCode) {
    showHostLobby(hostCode);
  } else if (joinCode) {
    openJoinLink(joinCode);
  } else {
    // Hauptadresse: direkt eine neue Lobby erstellen.
    // Host- und Beitrittslinks bleiben unverändert.
    createGame();
  }
}


initializeApp();
