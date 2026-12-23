/* Music Mix – Musikeinstellungen und optionaler automatischer Wiedergabetest */
(() => {
  'use strict';
  const CLIENT_ID = 'fc0ca59e363f454ca125c7dcdf6b723c';
  const TOKEN_MARGIN_MS = 60_000;
  // Regulärer Spielerwechsel: separate Ruhephase nach dem Beenden des alten Titels.
  // Die Zeiten betreffen Browserbefehle, nicht den tatsächlichen Spotify-Audiostart.
  const FIRST_TRACK_DELAY = 500;
  const RECOVERY_TRACK_DELAY = 1500;
  const QUIET_TRACK_DELAY = 750;
  const QUIET_CENTER_DELAY = 500;
  const NEXT_TRACK_DELAY = 1750;
  const IPAD_TRACK_DELAY = 350;
  const IPAD_CENTER_DELAY = 1400;
  function getTurnTiming(playbackMode, lobby) {
    if (playbackMode === "window" && lobby && webNextTiming?.key === windowTrackKey(lobby)) {
      return { directSwitch:false, centerDelay:webNextTiming.centerDelay ?? 0, earlySongAt:webNextTiming.songAt };
    }
    if (playbackMode === "helper" && lobby && helperState.nextTiming?.key === windowTrackKey(lobby)) {
      return { directSwitch:true, trackDelay:QUIET_TRACK_DELAY, centerDelay:QUIET_CENTER_DELAY, earlySongAt:helperState.nextTiming.songAt };
    }
    return playbackMode === "helper"
      ? { directSwitch:true, trackDelay:IPAD_TRACK_DELAY, centerDelay:IPAD_CENTER_DELAY }
      : { directSwitch:false, trackDelay:NEXT_TRACK_DELAY, centerDelay:900 };
  }
  const MODE_KEY = 'hitster_music_mode';
  const DEVICE_KEY = 'hitster_music_device';
  const LIMIT_KEY = 'hitster_music_rate_limit';
  function read(key) { try { return localStorage.getItem(key); } catch (_) { return null; } }
  function write(key, value) { try { localStorage.setItem(key, value); } catch (_) {} }
  function remove(key) { try { localStorage.removeItem(key); } catch (_) {} }
  function selectedDevice() { try { return JSON.parse(read(DEVICE_KEY) || 'null'); } catch (_) { return null; } }
  function validAccessToken(margin = 0) {
    const token = read('spotify_access_token');
    return token && Number(read('spotify_token_expires_at')) > Date.now() + margin ? token : null;
  }
  function hasValidLogin() { return Boolean(validAccessToken() || read('spotify_refresh_token')); }
  let confirmedMode = null;
  function mode() { return confirmedMode; }
  let blockedUntil = 0;
  function limitUntil() {
    const stored = read(LIMIT_KEY);
    return Math.max(blockedUntil, stored === 'manual' ? Infinity : Number(stored) || 0);
  }
  function checkRateLimit() {
    const limit = limitUntil();
    if (Date.now() < limit) throw new Error(Number.isFinite(limit) ? 'Spotify-Abruflimit. Bitte noch mindestens ' + Math.ceil((limit - Date.now()) / 1000) + ' Sekunden warten.' : 'Spotify-Abruflimit ohne Wartezeit. Bitte Kontingent im Developer Dashboard prüfen. Keine weiteren Anfragen aus dieser Lobby.');
  }
  async function handleRateLimit(response) {
    if (response.status === 429) {
      const retry = response.headers.get('Retry-After');
      const data = await response.json().catch(() => ({}));
      const seconds = Number(retry);
      const quota = (data.error?.reason || data.reason) === 'QUOTA_EXCEEDED';
      blockedUntil = !quota && retry !== null && retry.trim() !== '' && Number.isFinite(seconds) && seconds >= 0 ? Date.now() + Math.max(1, seconds) * 1000 : Infinity;
      write(LIMIT_KEY, Number.isFinite(blockedUntil) ? String(blockedUntil) : 'manual');
      throw new Error(Number.isFinite(blockedUntil) ? '429: Spotify-Abruflimit. Mindestens ' + Math.max(1, seconds) + ' Sekunden warten.' : '429: Kontingent überschritten oder keine Wartezeit verfügbar. Bitte Developer Dashboard prüfen.');
    }
  }

  // Nur eine Token-Erneuerung gleichzeitig in diesem Browser-Tab.
  let refreshInFlight = null;
  async function refreshAccessToken() {
    if (refreshInFlight) return refreshInFlight;
    checkRateLimit();
    const refreshToken = read('spotify_refresh_token');
    const previousAccessToken = read('spotify_access_token');
    if (!refreshToken) throw new Error('Bitte Spotify erneut verbinden.');

    refreshInFlight = (async () => {
      const response = await fetch('https://accounts.spotify.com/api/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'refresh_token',
          refresh_token: refreshToken,
          client_id: CLIENT_ID
        })
      });
      await handleRateLimit(response);
      const data = await response.json().catch(() => ({}));
      // Eine zwischenzeitliche Neuanmeldung nicht mit alten Tokens überschreiben.
      if (read('spotify_refresh_token') !== refreshToken ||
          read('spotify_access_token') !== previousAccessToken) {
        const current = validAccessToken();
        if (current) return current;
        throw new Error('Spotify-Anmeldung wurde geändert. Bitte erneut versuchen.');
      }
      if (!response.ok) {
        if (data.error === 'invalid_grant') {
          remove('spotify_refresh_token');
          remove('spotify_access_token');
          remove('spotify_token_expires_at');
          throw new Error('Spotify-Anmeldung nicht mehr gültig. Bitte Spotify erneut verbinden.');
        }
        throw new Error('Spotify-Token konnte nicht erneuert werden (' + response.status + '). ' + (data.error_description || data.error || 'Bitte später erneut versuchen.'));
      }
      const expiresIn = Number(data.expires_in);
      if (!data.access_token || !Number.isFinite(expiresIn) || expiresIn <= 0) {
        throw new Error('Spotify hat keinen gültigen neuen Token geliefert.');
      }
      write('spotify_access_token', data.access_token);
      write('spotify_token_expires_at', String(Date.now() + expiresIn * 1000));
      if (data.refresh_token) write('spotify_refresh_token', data.refresh_token);
      return data.access_token;
    })();
    try { return await refreshInFlight; }
    finally { refreshInFlight = null; }
  }

  async function getAccessToken() {
    if (refreshInFlight) return refreshInFlight;
    const token = validAccessToken(TOKEN_MARGIN_MS);
    if (token) return token;
    if (read('spotify_refresh_token')) return refreshAccessToken();
    const stillValid = validAccessToken();
    if (stillValid) return stillValid;
    throw new Error('Bitte Spotify erneut verbinden.');
  }

  async function request(path, method = 'GET', body) {
    checkRateLimit();
    const send = async token => {
      checkRateLimit();
      const headers = { Authorization: 'Bearer ' + token };
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      return fetch('https://api.spotify.com/v1/me/player' + path, { method, headers, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    };
    let token = await getAccessToken();
    let response = await send(token);
    if (response.status === 401) {
      // Höchstens ein erneuter API-Aufruf, niemals eine Endlosschleife.
      const current = validAccessToken();
      token = current && current !== token ? current : await refreshAccessToken();
      response = await send(token);
      if (response.status === 401) {
        if (read('spotify_access_token') === token) {
          remove('spotify_access_token');
          remove('spotify_token_expires_at');
          remove('spotify_refresh_token');
        }
        throw new Error('401: Bitte Spotify erneut verbinden.');
      }
    }
    await handleRateLimit(response);
    if (response.status === 403) throw new Error('403: Spotify Premium, Berechtigungen und Gerätezugriff prüfen. Gegebenenfalls erneut verbinden.');
    if (response.status === 404) throw new Error('404: Gerät nicht erreichbar. Spotify-App öffnen, Musik starten und Geräte erneut suchen.');
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(response.status + ': ' + (data.error?.message || response.statusText));
    }
    return response.status === 204 ? null : response.json();
  }
  function trackUri(value) {
    let id = value.trim();
    if (id.startsWith('spotify:track:')) id = id.slice(14);
    else if (/^https?:\/\//i.test(id)) {
      const url = new URL(id);
      if (url.hostname !== 'open.spotify.com') throw new Error('Bitte einen Spotify-Tracklink eingeben.');
      id = url.pathname.match(/\/track\/([A-Za-z0-9]{22})\/?$/)?.[1] || '';
    }
    if (!/^[A-Za-z0-9]{22}$/.test(id)) throw new Error('Bitte einen vollständigen Spotify-Songlink oder eine Track-ID eingeben.');
    return 'spotify:track:' + id;
  }
  function ensureStyles() {
    if (!document.getElementById('hitster-music-style')) {
      const style = document.createElement('style');
      style.id = 'hitster-music-style';
      style.textContent = `
        .hm-panel { margin:20px 0;padding:16px;border:1px solid #405448;border-radius:16px;background:#141d2a;text-align:left;color:#f7f7fb; }
        .hm-panel * { box-sizing:border-box; }
        .hm-panel h2 { font-size:19px;margin:0 0 12px;color:#f7f7fb; }
        .hm-panel .hm-status { font-weight:700;font-size:14px;color:#cbd5e1;margin:0 0 12px; }
        .hm-panel .hm-status.connected { color:#86efac; }
        .hm-panel .hm-label { display:block;font-size:13px;font-weight:700;color:#cbd5e1;margin:16px 0 8px; }
        .hm-panel .hm-choice { display:flex;gap:10px;align-items:flex-start;padding:12px;border-radius:10px;border:1px solid #475569;margin:8px 0;cursor:pointer;color:#f7f7fb; }
        .hm-panel .hm-choice:has(input:checked) { border-color:#4ade80;background:#16352c; }
        .hm-panel .hm-choice input { width:20px;height:20px;margin:2px 0 0;accent-color:#4ade80;flex-shrink:0; }
        .hm-panel .hm-choice small { display:block;color:#aeb5c6;margin-top:4px;line-height:1.4; }
        .hm-panel .hm-field { display:block;width:100%;padding:11px;border-radius:9px;background:#0e1624;border:1px solid #475569;font:inherit;font-size:16px;color:#f7f7fb;margin:0; }
        .hm-panel .hm-link { display:block;width:100%;padding:11px;border:1px solid #4ade80;border-radius:9px;background:transparent;text-decoration:none;text-align:center;color:#b8f36b;font:inherit;font-size:15px;font-weight:700;margin:10px 0 0;cursor:pointer; }
        .hm-panel .hm-link:disabled { opacity:.45;cursor:default; }
        .hm-panel .hm-note { color:#aeb5c6;font-size:12px;line-height:1.5;margin:12px 0 0;overflow-wrap:anywhere; }
        .hm-panel .hm-feedback { color:#cbd5e1;font-size:13px;line-height:1.5;margin:12px 0 0;overflow-wrap:anywhere; }
        .hm-panel .hm-feedback.hm-error { color:#fca5a5; }
        .hm-panel .hm-actions { display:grid;grid-template-columns:1fr 1fr;gap:8px; }
        .hm-panel [hidden] { display:none !important; }
      `;
      document.head.appendChild(style);
    }
  }
  function mount(container, lobbyCode, remote = {}) {
    if (!container) return;
    if (mount.cleanup) mount.cleanup();
    ensureStyles();
    confirmedMode = null;
    // Eine gespeicherte Auswahl ist nur ein Vorschlag, kein Öffnungsbefehl.
    let draftMode = ['window','helper'].includes(read(MODE_KEY)) ? read(MODE_KEY) : null;
    let previousConfirmedMode = null;
    container.innerHTML = `
      <section class="hm-panel" aria-label="Musikeinstellungen">
        <h2>♫ Musikeinstellungen</h2>
        <p class="hm-status" data-hm="status" role="status"></p>
        <a class="hm-link" href="spotify.html" target="_blank" rel="noopener" data-hm="login">Mit Spotify verbinden</a>
        <p class="hm-label">Wiedergabeart</p>
        <label class="hm-choice"><input type="radio" name="hitster-music-mode" value="window"><span><strong>PC / Laptop</strong><small>Spotify Web Player öffnet sich auf der Spielzentrale automatisch in einem separaten Fenster. Keine eigenen Spotify-Web-API-Aufrufe.</small></span></label>
        <label class="hm-choice"><input type="radio" name="hitster-music-mode" value="helper"><span><strong>iPad / Android-Tablet</strong><small>Chrome mit Musik-Hilfsseite im zweiten Fenster. Kein manuelles Verschieben von Tabs und keine eigenen Spotify-Web-API-Aufrufe.</small></span></label>
        <p class="hm-label">Weitere Wiedergabearten (Test)</p>
        <label class="hm-choice"><input type="radio" name="hitster-music-mode" value="app"><span><strong>Spotify-App</strong><small>Handy des Spielleiters / Bluetooth-Box</small></span></label>
        <label class="hm-choice"><input type="radio" name="hitster-music-mode" value="browser"><span><strong>Browser</strong><small>Wiedergabe auf dem Gerät mit geöffnetem Browserplayer</small></span></label>
        <label class="hm-choice"><input type="radio" name="hitster-music-mode" value="receiver"><span><strong>Spotify – Web-App mit Musikempfänger</strong><small>Für das iPad: Vollbild-Web-App und separater Chrome-Musikempfänger auf demselben Gerät.</small></span></label>
        <button type="button" class="hm-link" data-hm="confirm">Wiedergabeart bestätigen</button>
        <p class="hm-feedback" data-hm="selection-status" role="status" aria-live="polite">Bitte Spielzentrale auswählen und bestätigen. Spotify öffnet sich erst danach.</p>
        <div data-hm="window" hidden>
          <p class="hm-feedback" data-hm="window-status" role="status" aria-live="polite">Noch kein Fenster angefordert.</p>
          <button type="button" class="hm-link" data-hm="window-reopen">Spotify-Fenster erneut öffnen</button>
          <p class="hm-note" data-hm="helper-note" hidden>Auf dem Tablet in der Chrome-Lobby den Link „Musik-Hilfsseite öffnen“ gedrückt halten, „In neuem Fenster öffnen“ wählen und dort den Musik-Tab vorbereiten. Nach der Vorbereitung zur Lobby zurückkehren und Vollbild aktivieren. Beide Fenster und den Musik-Tab offen lassen.</p>
          <p class="hm-note" data-hm="receiver-note" hidden>Am iPad Chrome separat öffnen: <strong>${new URL('musikempfaenger.html',location.href).href.replace(/^https?:\/\//,'')}</strong>. Dort den Lobby-Code eingeben, Spotify öffnen und in ein eigenes Chrome-Fenster verschieben. Danach zur Web-App wechseln. Beide Chrome-Fenster geöffnet lassen. Keine eigene Spotify-Web-API; Hintergrundbetrieb noch nicht garantiert.</p>
          <p class="hm-note" data-hm="board-note">Das Fenster wird auf der Spielzentrale (PC oder Tablet) angefordert. Falls der Browser es blockiert, dort einmal auf „Spotify-Fenster öffnen“ tippen. Bei Bedarf dort bei Spotify anmelden und zum Spiel zurückkehren. Die Anmeldung und tatsächliche Wiedergabe können wir nicht überprüfen. Autoplay ist nicht garantiert; die Spotify-Nutzungsbedingungen gelten weiterhin.</p>
        </div>
        <div data-hm="app">
          <label class="hm-label" for="hm-device-select">Wiedergabegerät</label>
          <select class="hm-field" id="hm-device-select" data-hm="device"></select>
          <button type="button" class="hm-link" data-hm="search">Wiedergabegeräte suchen</button>
          <p class="hm-note">Spotify-App öffnen und anschließend zur Lobby zurückkehren. Falls das Gerät nicht gefunden wird, kurz einen Song starten.</p>
          <label class="hm-label" for="hm-track-input">Manueller Wiedergabetest</label>
          <input class="hm-field" id="hm-track-input" data-hm="track" type="text" placeholder="Spotify-Songlink oder Track-ID" autocomplete="off" autocapitalize="off" spellcheck="false">
          <div class="hm-actions">
            <button type="button" class="hm-link" data-hm="play">♫ Test abspielen</button>
            <button type="button" class="hm-link" data-hm="pause">Pause</button>
          </div>
          <p class="hm-feedback" data-hm="feedback" role="status" aria-live="polite"></p>
        </div>
        <div data-hm="browser" hidden>
          <p class="hm-note">Der Browserplayer bleibt separat verfügbar.</p>
          <a class="hm-link" href="player.html" target="_blank" rel="noopener">Browser-Wiedergabe testen</a>
        </div>
        <div data-hm="auto-panel">
          <label class="hm-label" for="hm-auto-test">Automatische Musikwiedergabe – Test</label>
          <select class="hm-field" id="hm-auto-test" data-hm="auto">
            <option value="off">Aus</option>
            <option value="simulation">Simulation ohne Spotify-Abfragen</option>
            <option value="spotify">Spotify-App (nur mit Spotify-Genehmigung)</option>
          </select>
          <p class="hm-note">Gilt nur für diese Lobby. Spotify untersagt Quiz-Integrationen ohne entsprechende Erlaubnis.</p>
        </div>
        <p class="hm-note">Die Geräteauswahl wird lokal gespeichert.</p>
      </section>`;
    const el = key => container.querySelector(`[data-hm="${key}"]`);
    const radios = [...container.querySelectorAll('input[name="hitster-music-mode"]')];
    const code = String(lobbyCode || '');
    el('auto').value = armedCode === code ? testMode : 'off';
    let devices = [];
    let searched = false;
    let busy = false;
    let disposed = false;
    let remoteBusy = false;
    let remoteRequestId = null;
    const alive = () => !disposed && container.isConnected;
    function feedback(message, error = false) {
      if (!alive()) return;
      el('feedback').textContent = message;
      el('feedback').classList.toggle('hm-error', error);
    }
    function update() {
      if (!alive()) return;
      const connected = hasValidLogin();
      const windowMode = ['window','receiver','helper'].includes(mode());
      el('receiver-note').hidden = mode() !== 'receiver';
      el('helper-note').hidden = mode() !== 'helper';
      el('board-note').hidden = mode() !== 'window';
      el('status').hidden = !mode() || windowMode;
      el('login').hidden = !mode() || windowMode;
      el('window').hidden = !windowMode;
      el('status').textContent = validAccessToken() ? '✓ Spotify-Anmeldung vorhanden' : connected ? '✓ Spotify-Anmeldung vorhanden – Token wird bei Bedarf erneuert' : 'Spotify-Anmeldung fehlt oder ist abgelaufen';
      el('status').classList.toggle('connected', connected);
      el('login').textContent = connected ? 'Spotify erneut verbinden' : 'Mit Spotify verbinden';
      radios.forEach(radio => { radio.checked = radio.value === draftMode; radio.disabled = busy || remoteBusy; });
      el('confirm').disabled = busy || remoteBusy || !draftMode || draftMode === mode();
      el('confirm').textContent = mode() ? '✓ Wiedergabeart bestätigt' : 'Wiedergabeart bestätigen';
      el('selection-status').textContent = mode() ? '✓ Auswahl bestätigt. Du kannst jetzt die Musik einrichten.' : 'Bitte Spielzentrale auswählen und bestätigen. Spotify öffnet sich erst danach.';
      el('window-reopen').disabled = remoteBusy;
      el('app').hidden = mode() !== 'app';
      el('browser').hidden = mode() !== 'browser';
      el('auto-panel').hidden = mode() !== 'app';
      el('auto').disabled = busy;
      el('search').disabled = busy || !connected;
      el('search').textContent = busy ? 'Bitte kurz warten …' : 'Wiedergabegeräte suchen';
      el('device').disabled = busy || !connected || !searched || !devices.length;
      el('play').disabled = busy || !connected || !selectedDevice()?.id || !el('track').value.trim();
      el('pause').disabled = busy || !connected || !selectedDevice()?.id;
    }
    function renderDevices() {
      if (!alive()) return;
      const select = el('device');
      const saved = selectedDevice();
      select.replaceChildren(new Option(searched ? 'Gerät auswählen' : 'Bitte Geräte suchen', ''));
      if (!searched && saved?.id) select.add(new Option('Zuletzt ausgewählt: ' + saved.name, saved.id));
      devices.forEach(device => select.add(new Option(device.name + (device.is_active ? ' – aktiv' : ''), device.id)));
      if (saved?.id && [...select.options].some(option => option.value === saved.id)) select.value = saved.id;
      update();
    }
    async function run(action) {
      if (busy || !alive()) return;
      busy = true; update();
      try { await action(); } catch (error) { feedback(error.message || String(error), true); }
      finally { busy = false; update(); }
    }
    el('search').onclick = () => run(async () => {
      feedback('Suche verfügbare Wiedergabegeräte …');
      const data = await request('/devices');
      if (!alive()) return;
      devices = (data?.devices || []).filter(device => device.id && !device.is_restricted);
      searched = true;
      const saved = selectedDevice();
      const match = devices.find(device => device.id === saved?.id) || (devices.length === 1 ? devices[0] : devices.find(device => device.is_active));
      if (match) write(DEVICE_KEY, JSON.stringify({ id:match.id, name:match.name }));
      else remove(DEVICE_KEY);
      renderDevices();
      feedback(match ? '✓ Wiedergabegerät ausgewählt: ' + match.name : devices.length ? devices.length + ' steuerbare Geräte gefunden. Bitte dein Smartphone auswählen.' : 'Kein steuerbares Gerät gefunden. Öffne Spotify und suche erneut. Falls nötig, starte kurz einen Song.');
    });
    el('device').onchange = () => {
      const device = devices.find(item => item.id === el('device').value);
      if (device) {
        write(DEVICE_KEY, JSON.stringify({ id:device.id, name:device.name }));
        feedback('✓ Wiedergabegerät ausgewählt: ' + device.name);
      } else {
        remove(DEVICE_KEY); feedback('Bitte ein Wiedergabegerät auswählen.');
      }
      update();
    };
    el('track').oninput = update;
    el('play').onclick = () => run(async () => {
      const device = selectedDevice();
      if (!device?.id) throw new Error('Bitte ein Wiedergabegerät auswählen.');
      const uri = trackUri(el('track').value);
      await request('/play?device_id=' + encodeURIComponent(device.id), 'PUT', { uris:[uri] });
      feedback('Wiedergabebefehl akzeptiert. Bitte prüfe, ob die Musik auf dem ausgewählten Gerät läuft.');
    });
    el('pause').onclick = () => run(async () => {
      const device = selectedDevice();
      if (!device?.id) throw new Error('Bitte ein Wiedergabegerät auswählen.');
      await request('/pause?device_id=' + encodeURIComponent(device.id), 'PUT');
      feedback('Pausenbefehl akzeptiert.');
    });
    el('auto').onchange = () => {
      if (armedCode !== code) {
        if (timer !== null) clearTimeout(timer);
        timer = null; lastTurnKey = null; latest = null; finishScheduled = false; playingDevice = null; appSession = null;
        gameMessage = ''; gameError = false;
      }
      armedCode = code;
      testMode = el('auto').value;
      if (testMode === 'spotify' && (!hasValidLogin() || !selectedDevice()?.id)) {
        testMode = 'off'; el('auto').value = 'off';
        feedback('Bitte zuerst Spotify verbinden und ein Gerät auswählen.', true);
      }
    };
    function showRemoteStatus(state) {
      if (!alive() || !['window','receiver','helper'].includes(mode()) || !state || (state.target || 'window') !== mode()) return;
      if (remoteRequestId && state.request_id !== remoteRequestId) return;
      if (state.action !== 'open') return;
      const messages = {
        pending: mode() === 'helper' ? 'Warte auf die Musik-Hilfsseite am Tablet …' : mode() === 'receiver' ? 'Warte auf den Musikempfänger in Chrome …' : 'Fenster auf der Spielzentrale angefordert …',
        open: '✓ Fenster erreichbar. Spotify-Anmeldung und Ton bitte selbst prüfen.',
        blocked: mode() === 'helper' ? 'Hilfsseite oder Musik-Tab nicht erreichbar. Bitte am Tablet vorbereiten.' : mode() === 'receiver' ? 'Bitte im Chrome-Musikempfänger auf Spotify-Fenster öffnen tippen.' : 'Fenster blockiert oder nicht erreichbar. Bitte auf der Spielzentrale manuell öffnen.',
        closed: 'Fenster geschlossen oder nicht mehr erreichbar. Bitte erneut öffnen.'
      };
      el('window-status').textContent = messages[state.status] || messages.pending;
      el('window-status').classList.toggle('hm-error', ['blocked', 'closed'].includes(state.status));
    }
    async function sendRemote(action, target = mode()) {
      if (!alive() || remoteBusy) return;
      remoteBusy = true;
      const requestId = globalThis.crypto?.randomUUID?.() || Date.now() + '-' + Math.random().toString(36).slice(2);
      remoteRequestId = requestId;
      if (action === 'open') showRemoteStatus({request_id:requestId, action, target, status:'pending'});
      update();
      try {
        if (typeof remote.send !== 'function') throw new Error('Fernsteuerung nicht verfügbar. Bitte beide Geräte neu laden.');
        await remote.send({request_id:requestId, action, target, status:'pending'});
      } catch (error) {
        if (alive() && action === 'open') {
          el('window-status').textContent = 'Fensteranforderung fehlgeschlagen: ' + (error.message || String(error));
          el('window-status').classList.add('hm-error');
        }
      } finally { remoteBusy = false; update(); }
    }
    el('window-reopen').onclick = () => sendRemote('open');
    radios.forEach(radio => radio.addEventListener('change', () => {
      if (!radio.checked || busy || remoteBusy) return;
      draftMode = radio.value;
      if (draftMode !== mode()) {
        confirmedMode = null;
        remoteRequestId = null;
      }
      update();
    }));
    el('confirm').onclick = () => {
      if (!alive() || busy || remoteBusy || !draftMode || draftMode === mode()) return;
      const oldMode = previousConfirmedMode;
      confirmedMode = draftMode;
      previousConfirmedMode = draftMode;
      write(MODE_KEY, draftMode);
      if (['window','receiver','helper'].includes(draftMode)) {
        testMode = 'off'; el('auto').value = 'off';
        if (timer !== null) clearTimeout(timer); timer = null;
        sendRemote('open');
      } else if (['window','receiver','helper'].includes(oldMode)) {
        sendRemote('close', oldMode);
      }
      update();
    };
    mount.remoteStatus = showRemoteStatus;
    mount.getRequestId = () => remoteRequestId;
    function refresh() { if (alive()) renderDevices(); else cleanup(); }
    function cleanup() {
      disposed = true;
      window.removeEventListener('focus', refresh);
      window.removeEventListener('storage', refresh);
      document.removeEventListener('visibilitychange', refresh);
      if (mount.cleanup === cleanup) { mount.cleanup = null; mount.remoteStatus = null; mount.getRequestId = null; }
    }
    window.addEventListener('focus', refresh);
    window.addEventListener('storage', refresh);
    document.addEventListener('visibilitychange', refresh);
    mount.cleanup = cleanup;
    renderDevices();
    // Kein automatisches Öffnen beim Mounten der Handy-Lobby.
  }
  // Testmodus nur für die ausdrücklich gewählte Lobby und diesen Browser-Tab.
  let armedCode = '';
  let testMode = 'off';
  let lastTurnKey = null;
  let latest = null;
  let timer = null;
  let queue = Promise.resolve();
  let playingDevice = null;
  let finishScheduled = false;
  let appSession = null;
  let gameMessage = '';
  let gameError = false;

  function paintGameStatus() {
    const panel = document.querySelector('.phone-game');
    if (!panel) return;
    let status = panel.querySelector('#hm-game-status');
    if (!status) {
      status = document.createElement('p');
      status.id = 'hm-game-status';
      status.setAttribute('role', 'status');
      status.style.cssText = 'font-size:13px;line-height:1.4;margin:12px 0;overflow-wrap:anywhere;';
      const target = panel.querySelector('.phone-turn-status');
      if (target) target.after(status); else panel.appendChild(status);
    }
    status.textContent = gameMessage;
    status.style.color = gameError ? '#fca5a5' : '#86efac';
  }
  function report(message, error = false) {
    gameMessage = message; gameError = error; paintGameStatus();
  }
  function enqueue(action) {
    queue = queue.then(action).catch(error => report('♫ ' + (error.message || String(error)), true));
  }
  function musicRecovery(previous,key){
    if(!previous)return false;
    try{return JSON.parse(previous).slice(-1)[0]!==JSON.parse(key).slice(-1)[0];}catch(_){return false;}
  }
  function syncGame(lobby, player) {
    if (!lobby || !player || !lobby.players?.some(p => p.id === player.id && p.isHost)) return;
    if (['window','receiver','helper'].includes(lobby.game_state?.music_playback)) return;
    if (!armedCode || String(lobby.code) !== armedCode || testMode === 'off' || mode() !== 'app') return;
    const session = String(lobby.game_state?.round_session || lobby.id || lobby.code);
    if (appSession !== session) {
      appSession = session;
      clearTimeout(timer); timer = null; lastTurnKey = null; latest = null;
      finishScheduled = false; playingDevice = null; gameMessage = ''; gameError = false;
    }
    const card = lobby.current_card;
    const song = card?.song;
    const key = JSON.stringify([session, lobby.round_number || 1,
      lobby.current_player_index || 0, song?.id ?? song?.spotifyId ?? null,lobby?.game_state?.music_attempt||0]);
    latest = { key, status: lobby.status, revealed: Boolean(card?.revealed) };
    if (gameMessage) paintGameStatus();

    if (lobby.status === 'finished') {
      if (timer !== null) { clearTimeout(timer); timer = null; }
      if (finishScheduled) return;
      finishScheduled = true;
      const finishedCode = armedCode;
      setTimeout(() => enqueue(async () => {
        if (armedCode !== finishedCode || appSession !== session || latest?.status !== 'finished') return;
        if (testMode === 'spotify' && playingDevice) {
          await request('/pause?device_id=' + encodeURIComponent(playingDevice), 'PUT');
          playingDevice = null;
        }
        report(testMode === 'simulation' ? '♫ Simulation: Spielende.' : '♫ Musiktest beendet.');
      }), card?.revealed ? 4250 : 0);
      return;
    }
    if (lobby.status !== 'started' || !song) return;
    if (card.revealed) {
      if (timer !== null) { clearTimeout(timer); timer = null; }
      return; // Musik während der Auflösung weiterlaufen lassen.
    }
    if (key === lastTurnKey) return; // Lückenauswahl und doppelte Realtime-Ereignisse ignorieren.
    const first = lastTurnKey === null, recovery=musicRecovery(lastTurnKey,key);
    lastTurnKey = key;
    if (timer !== null) clearTimeout(timer);
    report('♫ Neuer Song wird vorbereitet …');
    const expectedCode = armedCode;
    const spotifyId = song.spotifyId;
    timer = setTimeout(() => {
      timer = null;
      enqueue(async () => {
        if (armedCode !== expectedCode || appSession !== session || latest?.key !== key || latest?.status !== 'started' || latest.revealed) return;
        const uri = trackUri(String(spotifyId || '')); // Keine Suche und kein Fallback auf die Spotify-Such-API.
        if (testMode === 'simulation') { report('♫ Simulation: neuer Song erkannt. Keine Spotify-Abfrage.'); return; }
        if (testMode !== 'spotify') return;
        const device = selectedDevice();
        if (!device?.id) throw new Error('Kein Wiedergabegerät ausgewählt.');
        await request('/play?device_id=' + encodeURIComponent(device.id), 'PUT', { uris: [uri] });
        playingDevice = device.id;
        if (latest?.key === key && latest.status === 'started') report('♫ Wiedergabebefehl angenommen.');
      });
    }, first ? FIRST_TRACK_DELAY : recovery ? RECOVERY_TRACK_DELAY : NEXT_TRACK_DELAY);
  }
  // Separates Spotify-Fenster ausschließlich auf der Spielzentrale.
  // Kein SDK, kein Zugriff auf den Spotify-Seiteninhalt und keine Web-API.

  // Lokaler Chrome-Kanal: nur normale Spotify-Links, keine API oder Zugangsdaten.
  const helperState = {channel:null, id:null, peer:null, ready:false, seen:0, directSwitch:false,
    lobby:null, timer:null, session:null, turn:null, latest:null, finished:false,
    pending:null, ui:null, command:null, lastAck:null, lastTrackSent:null, interludePending:null, stoppedKey:null, nextTiming:null};
  function helperSend(type, extra={}) {
    helperState.channel?.postMessage({type, peer:helperState.peer, ...extra});
  }
  function helperStatus() {
    const h=helperState, ui=h.ui;
    if (!ui?.container.isConnected) return;
    const cmd=h.command;
    const ready=h.ready && Date.now()-h.seen<15000;
    ui.status.textContent=ready?('✓ Musik-Tab vorbereitet. Spotify-Anmeldung und Ton bitte selbst prüfen.'+(h.directSwitch?' Direkter Songwechsel aktiv (klassisch).':'')):h.peer?'Musik-Tab wird vorbereitet oder ist nicht erreichbar.':'Hilfsseite noch nicht verbunden. Link gedrückt halten und in neuem Fenster öffnen.';
    if (!cmd || cmd.action!=='open') return;
    const value=ready?'open':cmd.status==='open'?'closed':'pending';
    const key=cmd.request_id+':'+value;
    if (value==='pending'||h.lastAck===key||cmd.status===value) return;
    h.lastAck=key;
    Promise.resolve(ui.ack?.(cmd.request_id,value)).catch(()=>{if(h.lastAck===key)h.lastAck=null;});
  }
  function helperChannel() {
    const h=helperState;
    if(h.channel) return true;
    if(!('BroadcastChannel' in window)) return false;
    h.id=globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+Math.random().toString(36).slice(2);
    h.channel=new BroadcastChannel('hitster-music-helper-'+h.id);
    h.channel.onmessage=({data:m})=>{
      if(!m||typeof m.peer!=='string')return;
      if(m.type==='ready'){
        if(h.peer&&h.peer!==m.peer&&Date.now()-h.seen<15000)return;
        h.peer=m.peer;h.seen=Date.now();h.ready=Boolean(m.opened&&m.prepared);h.directSwitch=m.directSwitch===true;
        helperStatus();
      }else if(m.type==='interlude-ack'&&m.peer===h.peer&&h.interludePending?.id===m.request){
        const pending=h.interludePending;
        const ok=m.ok===true&&h.turn===pending.key&&h.latest?.key===pending.key&&!h.finished;
        if(ok)h.stoppedKey=pending.key;
        finishHelperInterlude(ok);
      }else if(m.type==='ack'&&m.peer===h.peer&&h.pending?.id===m.request){
        clearTimeout(h.pending.timeout);h.pending=null;
        if(!m.ok)webNotice('Musik-Hilfsseite: '+(m.reason||'Songlink konnte nicht übergeben werden.'));
        else document.getElementById('hm-window-notice')?.remove();
      }
    };
    return true;
  }
  function mountHelperLobby(container, code, ack) {
    const h=helperState;
    if(h.ui) {clearInterval(h.ui.monitor);h.ui=null;}
    if(!helperChannel())return;
    if(h.lobby!==code){h.lobby=code;h.command=null;h.lastAck=null;}
    clearTimeout(h.timer);h.timer=null;h.session=null;h.turn=null;h.latest=null;h.finished=false;finishHelperInterlude(false);h.stoppedKey=null;h.nextTiming=null;
    const panel=document.createElement('section');panel.className='hm-panel';panel.hidden=true;
    panel.innerHTML=`<h2>♫ Tablet – Musik-Hilfsseite</h2><p class="hm-note">Link gedrückt halten, „In neuem Fenster öffnen“ auswählen. Dort Musik-Tab vorbereiten. Danach zurück zur Lobby und Vollbild aktivieren.</p><a class="hm-link" data-helper-link target="_blank" rel="noopener">Musik-Hilfsseite öffnen</a><p class="hm-feedback" data-helper-status role="status">Noch nicht verbunden.</p><button class="hm-link" type="button" data-helper-ping>Verbindung prüfen</button>`;
    container.appendChild(panel);
    const url=new URL('musik-hilfsseite.html?v=4',location.href);url.searchParams.set('helper',h.id);
    panel.querySelector('[data-helper-link]').href=url.href;
    const ping=()=>{helperSend('ping',{prepare:true});helperStatus();};
    panel.querySelector('[data-helper-ping]').onclick=ping;
    h.ui={container:panel,ack,status:panel.querySelector('[data-helper-status]'),monitor:setInterval(()=>{
      if(!panel.isConnected){clearInterval(h.ui?.monitor);h.ui=null;return;}
      if(!panel.hidden)ping();
    },2000)};
  }
  function syncHelperLobby(lobby){
    const h=helperState;
    if(!h.ui||!h.ui.container.isConnected||lobby?.status!=='waiting'||String(lobby.code)!==h.lobby)return;
    const cmd=lobby.game_state?.music_window;
    h.ui.container.hidden=cmd?.target!=='helper'||cmd.action!=='open';
    if(cmd?.target!=='helper'||cmd.action!=='open'){
      if(h.command){helperSend('park');h.ready=false;}
      h.command=null;h.lastAck=null;return;
    }
    const changed=h.command?.request_id!==cmd.request_id;
    if(changed)h.lastAck=null;
    h.command=cmd;
    if(changed)helperSend('ping',{prepare:true});
    helperStatus();
  }
  function syncHelperGame(lobby){
    const h=helperState;
    if(h.ui){clearInterval(h.ui.monitor);h.ui=null;}
    if(lobby?.game_state?.music_playback!=='helper')return;
    if(!helperChannel())return;
    const code=String(lobby.code||''),session=String(lobby.game_state?.round_session||lobby.id||code);
    if(h.session!==session){clearTimeout(h.timer);h.timer=null;h.session=session;h.turn=null;h.latest=null;h.finished=false;h.lastTrackSent=null;finishHelperInterlude(false);h.stoppedKey=null;h.nextTiming=null;}
    h.lobby=code;
    if(lobby.status==='finished'){
      if(h.finished)return;
      h.finished=true;clearTimeout(h.timer);finishHelperInterlude(false);h.stoppedKey=null;h.nextTiming=null;
      h.timer=setTimeout(()=>{if(h.session===session&&h.finished){helperSend('park');h.ready=false;}},lobby.current_card?.revealed?4250:0);
      return;
    }
    const card=lobby.current_card;
    if(lobby.status!=='started'||!card?.song)return;
    const key=JSON.stringify([session,lobby.round_number||1,lobby.current_player_index||0,card.song.id??card.song.spotifyId??null,lobby?.game_state?.music_attempt||0]);
    h.latest={key,revealed:Boolean(card.revealed)};
    if(lobby.game_state?.pause?.active){clearTimeout(h.timer);h.timer=null;if(h.turn===null)h.turn=key;return;}
    if(card.revealed){clearTimeout(h.timer);h.timer=null;return;}
    if(h.turn===key)return;
    const first=h.turn===null, quiet=!first&&h.stoppedKey===h.turn,recovery=musicRecovery(h.turn,key);
    finishHelperInterlude(false);h.stoppedKey=null;h.turn=key;clearTimeout(h.timer);
    const delay=lobby.game_state?.quiz?450:first?FIRST_TRACK_DELAY:recovery?RECOVERY_TRACK_DELAY:quiet?QUIET_TRACK_DELAY:IPAD_TRACK_DELAY;
    h.nextTiming=quiet?{key,songAt:performance.now()+delay}:null;
    h.timer=setTimeout(()=>{
      h.timer=null;
      if(h.session!==session||h.finished||h.latest?.key!==key||h.latest.revealed)return;
      try{
        if(!h.peer||!h.ready)throw new Error('Musik-Hilfsseite nicht vorbereitet.');
        const uri=trackUri(String(card.song.spotifyId||''));
        if(h.pending)clearTimeout(h.pending.timeout);
        const id=globalThis.crypto?.randomUUID?.()||Date.now().toString(36);
        h.pending={id,timeout:setTimeout(()=>{if(h.pending?.id===id){h.pending=null;webNotice('Keine Rückmeldung der Musik-Hilfsseite. Bitte Chrome-Fenster prüfen.');}},15000)};
        helperSend('track',{track:uri.slice(14),request:id});
        h.lastTrackSent=key; // Nur Übergabe des Links, kein bestätigter Spotify-Audiostart.
      }catch(error){webNotice(error.message||String(error));}
    },delay);
  }

  function finishHelperInterlude(ok) {
    const pending=helperState.interludePending;
    if(!pending)return;
    clearTimeout(pending.timeout);helperState.interludePending=null;pending.resolve(ok);
  }
  function endTurnPlayback(lobby) {
    if(lobby?.status!=="started"||!lobby.current_card?.revealed||lobby.game_state?.pause?.active)return false;
    const key=windowTrackKey(lobby), playback=lobby.game_state?.music_playback;
    if(playback==="window"){
      if(webTurnKey!==key||webLatest?.key!==key||webFinished)return false;
      return parkWebWindow();
    }
    if(playback!=="helper")return false;
    const h=helperState;
    // Android-Test: im klassischen Modus Spotify beim Spielerwechsel nicht
    // entladen. Der nächste Songlink ersetzt den laufenden Titel direkt.
    // Quizmodi behalten ihre definierten Stillephasen (z.B. Songvergleich).
    if(h.directSwitch&&!lobby.game_state?.quiz)return false;
    if(h.turn!==key||h.latest?.key!==key||!h.peer||!h.ready||h.finished)return false;
    if(h.stoppedKey===key)return true;
    if(h.interludePending)return false;
    return new Promise(resolve=>{
      const id=globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+Math.random().toString(36);
      h.interludePending={id,key,resolve,timeout:setTimeout(()=>finishHelperInterlude(false),1250)};
      try{helperSend("interlude",{request:id});}catch(_){finishHelperInterlude(false);}
    });
  }

  function helperTrackRequested(lobby) {
    if(lobby?.status!=="started" || lobby.game_state?.music_playback!=="helper" || !lobby.current_card?.song)return false;
    const code=String(lobby.code||''),session=String(lobby.game_state?.round_session||lobby.id||code);
    const song=lobby.current_card.song;
    const key=JSON.stringify([session,lobby.round_number||1,lobby.current_player_index||0,song.id??song.spotifyId??null,lobby?.game_state?.music_attempt||0]);
    return helperState.lobby===code && helperState.session===session && helperState.lastTrackSent===key;
  }

  // Optionaler Windows-Helfer. Nur auf der Spielzentrale, kein Spotify-API-Zugriff.
  // Lokale Verbindung wird ausschliesslich durch den Nutzer in der Lobby aktiviert.
  const audioHelper = { token:null, ready:false, pauseSupported:false, fading:false, timer:null, attempt:0, busy:false, status:null };
  function audioLabel(text) {
    if (audioHelper.status?.isConnected) audioHelper.status.textContent = text;
  }
  async function audioRequest(path, method='GET', secret=audioHelper.token, timeout=1000) {
    if (!secret) return null;
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),timeout);
    try {
      const response=await fetch('http://127.0.0.1:17643/'+path,{
        method,headers:{'X-Hitster-Token':secret},cache:'no-store',credentials:'omit',
        redirect:'error',signal:controller.signal
      });
      if(!response.ok) return null;
      return await response.json();
    } catch(_) { return null; }
    finally { clearTimeout(timer); }
  }
  function audioMonitor(delay=1000) {
    clearTimeout(audioHelper.timer);
    if(!audioHelper.token) return;
    const token=audioHelper.token;
    audioHelper.timer=setTimeout(async()=>{
      const result=await audioRequest('status','GET',token,1500);
      if(audioHelper.token!==token) return;
      if(result?.ok){
        audioHelper.ready=true;audioHelper.pauseSupported=result.pauseSupported===true;audioHelper.attempt=0;
        audioLabel(audioHelper.pauseSupported?'Audio Helper verbunden – Fade-out und Pause aktiv.':'Audio Helper verbunden – Fade-out aktiv.');
        audioMonitor(20000);
      }else{
        audioHelper.ready=false;audioHelper.pauseSupported=false;
        if(++audioHelper.attempt>=20){
          audioLabel('Audio Helper nicht erreichbar. Musik funktioniert weiterhin normal. Erneut starten oder Browserfreigabe pruefen.');
          return;
        }
        audioMonitor(1000);
      }
    },delay);
  }
  function launchAudioHelper() {
    if(audioHelper.ready){audioLabel('Audio Helper bereits verbunden.');return;}
    if(!audioHelper.token){
      audioHelper.token=Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,'0')).join('');
    }
    audioHelper.attempt=0;
    audioLabel('Audio Helper startet. Externes Programm und lokalen Zugriff bei Nachfrage erlauben.');
    // Der Protokollaufruf erfolgt direkt durch einen Klick auf der Spielzentrale.
    // Browser koennen eine Bestaetigung verlangen; kein automatischer Download.
    location.href='hitster-audio-helper://start/'+audioHelper.token;
    audioMonitor(750);
  }
  function audioFade() {
    if(!audioHelper.ready||!audioHelper.token||audioHelper.fading) return;
    const token=audioHelper.token;
    audioHelper.fading=true;
    void audioRequest('fade','POST',token).then(result=>{
      if(audioHelper.token!==token) return;
      if(!result?.ok){
        // Bei mehreren/keiner Chrome-Sitzung wird sicherheitshalber nichts veraendert.
        audioLabel('Fade-out uebersprungen: keine eindeutige aktive Chrome-Audiositzung.');
      }
    });
  }
  function audioRestore() {
    if(!audioHelper.fading) return;
    audioHelper.fading=false;
    void audioRequest('restore','POST');
  }
  function audioStop() {
    const token=audioHelper.token;
    clearTimeout(audioHelper.timer);
    audioHelper.token=null;audioHelper.ready=false;audioHelper.pauseSupported=false;audioHelper.fading=false;audioHelper.attempt=0;
    if(token)void audioRequest('stop','POST',token);
    audioLabel('Audio Helper nicht verbunden.');
  }
  // Best effort; der lokale Helfer hat zusaetzlich ein eigenes kurzes Restore-Timeout.
  window.addEventListener('pagehide',audioStop);

  // Serialisierte Medienbefehle: Resume kann auch während einer noch
  // laufenden Pause-Anfrage eintreffen, darf sie aber nicht überholen.
  let mediaPauseKey=null, mediaPauseSucceeded=false, mediaPauseQueue=Promise.resolve();
  function pauseHelperAvailable(){return Boolean(audioHelper.ready&&audioHelper.pauseSupported&&audioHelper.token);}
  function syncMediaPause(lobby,key){
    const paused=Boolean(lobby.game_state?.pause?.active);
    if(paused){
      if(mediaPauseKey===key)return;
      mediaPauseKey=key;
      const token=audioHelper.token;
      mediaPauseQueue=mediaPauseQueue.catch(()=>{}).then(async()=>{
        mediaPauseSucceeded=false;
        if(!pauseHelperAvailable()||audioHelper.token!==token){webNotice('Audio Helper mit Pause-Funktion nicht verbunden. Musik manuell pausieren und vor dem Fortsetzen wieder starten.');return;}
        audioRestore();
        const result=await audioRequest('pause','POST',token,13000);
        mediaPauseSucceeded=result?.ok===true;
        if(!mediaPauseSucceeded)webNotice('Musik konnte nicht automatisch pausiert werden. Bitte in Spotify manuell pausieren und fortsetzen.');
      });
    }else if(mediaPauseKey!==null){
      mediaPauseKey=null;
      const token=audioHelper.token;
      mediaPauseQueue=mediaPauseQueue.catch(()=>{}).then(async()=>{
        if(!mediaPauseSucceeded)return;
        mediaPauseSucceeded=false;
        const result=await audioRequest('resume','POST',token,9000);
        if(!result?.ok)webNotice('Musik konnte nicht automatisch fortgesetzt werden. Bitte Spotify manuell starten.');
        else document.getElementById('hm-window-notice')?.remove();
      });
    }
  }
  let webWindow = null;
  let webCode = '';
  let webSession = null;
  let webTurnKey = null;
  let webTimer = null;
  let webLatest = null;
  let webFinished = false;
  let webParked = false;
  let webEarlyFade = null, webNextTiming = null;
  function windowTrackKey(lobby) {
    const song = lobby?.current_card?.song;
    return JSON.stringify([String(lobby?.game_state?.round_session || lobby?.id || lobby?.code || ''), lobby?.round_number || 1, lobby?.current_player_index || 0, song?.id ?? song?.spotifyId ?? null,lobby?.game_state?.music_attempt||0]);
  }
  // Vor dem Teleport ausblenden, ohne den DB-Spielzug vorzeitig weiterzuschalten.
  function beginWindowRevealFade(lobby) {
    if (lobby?.game_state?.pause?.active || lobby?.game_state?.music_playback !== 'window' || lobby.status !== 'started' || !lobby.current_card?.revealed || !audioHelper.ready || !audioHelper.token || !webAvailable()) return null;
    const key = windowTrackKey(lobby);
    if (webTurnKey !== key || webLatest?.key !== key || webFinished) return null;
    if (webEarlyFade?.key === key) return webEarlyFade.at;
    if (audioHelper.fading) return null;
    const at = performance.now();
    webEarlyFade = { key, at };
    audioFade();
    return at;
  }

  function webAvailable() {
    try { return Boolean(webWindow && !webWindow.closed); }
    catch (_) { return false; }
  }
  function webNotice(message) {
    let notice = document.getElementById('hm-window-notice');
    if (!notice) {
      notice = document.createElement('div');
      notice.id = 'hm-window-notice';
      notice.setAttribute('role', 'status');
      notice.style.cssText = 'position:fixed;top:80px;right:20px;max-width:min(420px,90vw);z-index:10000;padding:12px;border:1px solid #f59e0b;border-radius:10px;background:#141d2a;color:#fde68a;font:14px Arial,sans-serif;cursor:pointer;';
      notice.title = 'Hinweis schließen';
      notice.onclick = () => notice.remove();
      document.body.appendChild(notice);
    }
    notice.textContent = message;
  }
  function resetWebTurn() {
    audioRestore();
    clearTimeout(webTimer);
    webTimer = null; webTurnKey = null; webLatest = null; webFinished = false; webEarlyFade = null; webNextTiming = null;
  }
  // Nur die von Music Mix geöffnete Fensterreferenz behalten. Nicht neu öffnen
  // oder fokussieren, solange sie erreichbar ist. Eine leere Seite entlädt
  // den Web Player bei Spielende, ohne das Browserfenster zu schließen.
  function parkWebWindow() {
    if (!webAvailable()) return false;
    if (webParked) return true;
    try {
      webWindow.location.href = 'about:blank';
      webParked = true;
      return true;
    } catch (error) {
      webNotice('Spotify konnte nicht beendet werden. Bitte im Spotify-Fenster manuell pausieren.');
      return false;
    }
  }
  function switchWebLobby(code) {
    if (webCode === code) return;
    if (webCode) audioStop();
    if (webLatest || webFinished) parkWebWindow();
    resetWebTurn();
    if (!webAvailable()) { webWindow = null; webParked = false; }
    webCode = code;
    webSession = null;
  }
  let webLobby = null;
  function mountWindowLobby(container, lobbyCode, remote = {}) {
    if (!container) return;
    if (webLobby) webLobby.cleanup();
    ensureStyles();
    const code = String(lobbyCode || '');
    switchWebLobby(code);
    if (webFinished) { parkWebWindow(); resetWebTurn(); webSession = null; }
    container.innerHTML = `
      <section class="hm-panel" aria-label="Spotify Web Player">
        <h2>♫ Spotify Web Player</h2>
        <p class="hm-note">Wähle die Fensterlösung am Handy. Das Spotify-Fenster wird automatisch angefordert. Wenn der Browser es blockiert, öffne es hier einmal manuell. Bei Bedarf bei Spotify anmelden und zum Spielbrett zurückkehren. Fenster oder Tab offen lassen. Nach Spielende bleibt das Fenster für die nächste Runde geöffnet. Auf dem iPad den Spotify-Tab bei Bedarf einmal in ein eigenes Chrome-Fenster verschieben.</p>
        <button type="button" class="hm-link" data-web-open>Spotify-Fenster öffnen</button>
        <button type="button" class="hm-link" data-web-close>Spotify-Fenster schließen</button>
        <p class="hm-feedback" data-web-status role="status">Noch kein Spotify-Fenster geöffnet.</p>
        <p class="hm-note">Keine eigenen Spotify-Web-API-Aufrufe. Anmeldung, Ton und Autoplay können nicht ausgelesen werden. Tablets können Spotify in einem neuen Tab öffnen.</p>
      </section>`;
    const status = container.querySelector('[data-web-status]');
    if (!remote.receiver && /Windows/i.test(navigator.userAgent)) {
      const audioPanel=document.createElement('div');
      audioPanel.style.cssText='margin-top:12px;padding-top:10px;border-top:1px solid #ffffff24;display:grid;gap:6px;';
      audioPanel.innerHTML=`<strong>Sanfter Musik-Ausklang &amp; Pause (optional)</strong>
        <p style="font-size:12px;color:#aeb5c6;margin:0">Windows-Hilfe installieren oder auf die neue Version aktualisieren. Vor Spielstart hier aktivieren. Andere Chrome-Tabs koennen ebenfalls leiser werden.</p>
        <details data-audio-install>
          <summary style="cursor:pointer;color:#b8f36b;font-size:14px;font-weight:700;padding:8px 0">Erstinstallation auf diesem Laptop</summary>
          <a class="hm-link" href="Music-Mix-Audio-Helper-v1.zip" download="Music-Mix-Audio-Helper-v1.zip">1. Audio Helper als ZIP herunterladen</a>
          <p style="font-size:13px;line-height:1.45;margin:6px 0">2. Im Download-Ordner per Rechtsklick auf die ZIP „Alle extrahieren…“ wählen. Den vorgeschlagenen Ordner <b>Music-Mix-Audio-Helper-v1</b> beibehalten.</p>
          <p style="font-size:13px;line-height:1.45;margin:6px 0">3. Windows PowerShell ohne Administratorrechte öffnen. Befehl kopieren, einfügen und Enter drücken. Er prüft die Datei vor der Installation.</p>
          <textarea class="hm-field" data-audio-install-command readonly rows="3" aria-label="PowerShell-Installationsbefehl" spellcheck="false" style="font:12px/1.5 monospace;box-sizing:border-box;resize:vertical;overflow-wrap:anywhere"></textarea>
          <button type="button" class="hm-link" data-audio-copy>PowerShell-Befehl kopieren</button>
          <p class="hm-feedback" data-audio-copy-status role="status" aria-live="polite" style="margin:6px 0"></p>
          <p style="font-size:13px;line-height:1.45;margin:6px 0">4. Mit J und Enter bestätigen. Danach „Audio Helper starten“ wählen und die Browserabfrage bestätigen. Die Skriptrichtlinie gilt nur für den gestarteten PowerShell-Prozess.</p>
        </details>
        <button type="button" class="hm-link" data-audio-launch>Audio Helper starten</button>
        <button type="button" class="hm-link" data-audio-stop>Audio Helper beenden</button>
        <p role="status" class="hm-feedback" data-audio-status>Audio Helper nicht verbunden.</p>`;
      status.closest('section').appendChild(audioPanel);
      audioHelper.status=audioPanel.querySelector('[data-audio-status]');
      if(audioHelper.ready)audioLabel(audioHelper.pauseSupported?'Audio Helper verbunden – Fade-out und Pause aktiv.':'Audio Helper verbunden – Fade-out aktiv.');
      const installCommand=audioPanel.querySelector('[data-audio-install-command]');
      const copyStatus=audioPanel.querySelector('[data-audio-copy-status]');
      installCommand.value=String.raw`$file = "$HOME\Downloads\Music-Mix-Audio-Helper-v1\Hitster-Audio-Helper.ps1"; if (!(Test-Path -LiteralPath $file -PathType Leaf)) { Write-Warning 'Datei fehlt. ZIP in den angegebenen Download-Ordner entpacken und Ordnernamen pruefen.' } elseif ((Get-FileHash -LiteralPath $file -Algorithm SHA256 -ErrorAction Stop).Hash -ne '20510417B165D24DCA1DF983C5B287D983FBE9DEDED404C286ED73559C63FE7F') { Write-Warning 'Datei weicht vom Original ab. Bitte ZIP erneut herunterladen und entpacken.' } else { powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$file" }`;
      audioPanel.querySelector('[data-audio-copy]').onclick=async()=>{
        try {
          await navigator.clipboard.writeText(installCommand.value);
          copyStatus.textContent='Befehl kopiert. Jetzt in PowerShell einfügen.';
        } catch (_) {
          installCommand.focus();
          installCommand.select();
          copyStatus.textContent='Befehl markiert. Strg+C drücken und in PowerShell einfügen.';
        }
      };
      audioPanel.querySelector('[data-audio-launch]').onclick=launchAudioHelper;
      audioPanel.querySelector('[data-audio-stop]').onclick=audioStop;
    }
    const alive = () => container.isConnected && webCode === code;
    let command = null, lastHandled = null, lastQueued = null;
    function reportWindow(value, message) {
      if (!alive()) return;
      status.textContent = message;
      if (!command || command.action !== 'open' && value !== 'closed' || typeof remote.ack !== 'function') return;
      const id = command.request_id;
      const key = id + ':' + value;
      if (key === lastQueued) return;
      lastQueued = key;
      Promise.resolve(remote.ack(id, value)).catch(error => {
        if (lastQueued === key) lastQueued = null;
        if (alive()) status.textContent = message + ' (Rückmeldung fehlgeschlagen: ' + (error.message || String(error)) + ')';
      });
    }
    function openWindow() {
      if (!alive()) return;
      try {
        if (!webAvailable()) {
          webParked = false;
          webWindow = window.open('https://open.spotify.com/', 'hitsterSpotifyWindow', 'popup,width=980,height=720');
        }
        if (!webAvailable()) throw new Error('Fenster blockiert oder Verbindung getrennt. Bitte hier manuell öffnen.');
        wasAvailable = true;
        reportWindow('open', webParked ? 'Vorhandenes Fenster bereit. Der erste Song wird bei Spielstart geladen.' : 'Fenster erreichbar. Bei Bedarf anmelden und zum Spiel zurückkehren.');
      } catch (error) { reportWindow('blocked', error.message || String(error)); }
    }
    function closeWindow() {
      if (!alive()) return;
      if (webAvailable()) { try { webWindow.close(); } catch (_) {} }
      audioStop();
      webWindow = null;
      webParked = false;
      wasAvailable = false;
      reportWindow('closed', 'Fenster geschlossen oder nicht mehr erreichbar.');
    }
    function sync(lobby) {
      if (!alive() || lobby?.status !== 'waiting' || String(lobby.code) !== code) return;
      const next = lobby.game_state?.music_window;
      if (!next?.request_id || !['open','close'].includes(next.action) || (next.target || 'window') !== (remote.receiver ? 'receiver' : 'window')) { command = null; return; }
      if (next.request_id !== command?.request_id) { lastQueued = null; command = next; }
      else command = next;
      if (next.request_id === lastHandled) return;
      lastHandled = next.request_id;
      if (next.action === 'close') closeWindow();
      else if (next.status === 'pending') openWindow();
      else if (webAvailable()) reportWindow('open', 'Fenster erreichbar. Bitte offen lassen.');
      else reportWindow('closed', 'Fenster nicht erreichbar. Bitte erneut öffnen.');
    }
    container.querySelector('[data-web-open]').onclick = openWindow;
    container.querySelector('[data-web-close]').onclick = closeWindow;
    let wasAvailable = webAvailable();
    if (wasAvailable) status.textContent = 'Fenster erreichbar. Bitte offen lassen.';
    const monitor = setInterval(() => {
      if (!alive()) { cleanup(); return; }
      const available = webAvailable();
      if (wasAvailable && !available && command?.action === 'open') reportWindow('closed', 'Fenster geschlossen oder nicht mehr erreichbar.');
      wasAvailable = available;
    }, 1000);
    function cleanup() { clearInterval(monitor); if (webLobby?.sync === sync) webLobby = null; }
    webLobby = { sync, cleanup };
    if (!remote.receiver) mountHelperLobby(container, code, remote.ack);
  }
  function syncWindowLobby(lobby, isBoard) {
    if (isBoard) { webLobby?.sync(lobby); syncHelperLobby(lobby); }
    else mount.remoteStatus?.(lobby?.game_state?.music_window);
  }
  function syncWindowGame(lobby) {
    if (webLobby) webLobby.cleanup();
    syncHelperGame(lobby);
    if (!lobby || lobby.game_state?.music_playback !== 'window') { if(audioHelper.token)audioStop(); return; }
    const code = String(lobby.code || '');
    switchWebLobby(code);
    const session = String(lobby.game_state?.round_session || lobby.id || code);
    if (webSession !== session) {
      resetWebTurn(); webSession = session;
    }
    if (lobby.status === 'finished') {
      if (webFinished) return; // Realtime-Duplikate dürfen den Stopp-Timer nicht löschen.
      clearTimeout(webTimer); webTimer = null;
      webFinished = true;
      webEarlyFade = null; webNextTiming = null;
      const park = () => {
        webTimer = null;
        if (webCode !== code || webSession !== session || !webFinished) return;
        parkWebWindow();
        // Nach der Siegerehrung bleibt der aktivierte Audio Helper für
        // "Neue Runde" in derselben Lobby verbunden. Nur Lautstärke zurücksetzen.
        audioRestore();
      };
      webTimer = setTimeout(park, lobby.current_card?.revealed ? 4250 : 0);
      return;
    }
    const card = lobby.current_card;
    if (lobby.status !== 'started' || !card?.song) return;
    const key = JSON.stringify([session, lobby.round_number || 1, lobby.current_player_index || 0, card.song.id ?? card.song.spotifyId ?? null,lobby?.game_state?.music_attempt||0]);
    webLatest = { key, revealed: Boolean(card.revealed) };
    syncMediaPause(lobby,key);
    if(lobby.game_state?.pause?.active){
      // Kein neuer Songlink während der Pause. Bei Neuladen den alten Song
      // nicht neu starten; im Zweifel die bestehende Wiedergabe manuell bedienen.
      clearTimeout(webTimer);webTimer=null;
      if(webTurnKey===null)webTurnKey=key;
      return;
    }
    if (card.revealed) { clearTimeout(webTimer); webTimer = null; if (webEarlyFade?.key !== key) audioRestore(); return; }
    if (key === webTurnKey) return;
    const first = webTurnKey === null, recovery=musicRecovery(webTurnKey,key);
    const early = !first && webEarlyFade?.key === webTurnKey ? webEarlyFade : null;
    const quiet = !first && webParked;
    webEarlyFade = null;
    webTurnKey = key;
    clearTimeout(webTimer);
    const delay = lobby.game_state?.quiz ? 450 : first ? FIRST_TRACK_DELAY : recovery ? RECOVERY_TRACK_DELAY : quiet ? QUIET_TRACK_DELAY : early ? Math.max(0, NEXT_TRACK_DELAY - (performance.now() - early.at)) : NEXT_TRACK_DELAY;
    webNextTiming = (early||quiet) ? { key, songAt:performance.now() + delay, centerDelay:quiet?QUIET_CENTER_DELAY:0 } : null;
    if(!lobby.game_state?.quiz && !first && !recovery && !early && !quiet && webAvailable()) audioFade();
    webTimer = setTimeout(() => {
      webTimer = null;
      if (webCode !== code || webSession !== session || webLatest?.key !== key || webLatest.revealed || webFinished) return;
      try {
        if (!webAvailable()) throw new Error('Spotify-Fenster nicht erreichbar. Bitte das Fenster in der Lobby der Spielzentrale vor dem Spielstart öffnen.');
        const uri = trackUri(String(card.song.spotifyId || ''));
        webWindow.location.href = 'https://open.spotify.com/track/' + uri.slice(14);
        webParked = false;
        document.getElementById('hm-window-notice')?.remove();
      } catch (error) { webNotice(error.message || String(error)); }
      finally { audioRestore(); } // Neuer Song: sofort alte Lautstaerke, kein Fade-in.
    }, delay);
  }
  function stopReceiver() { resetWebTurn(); webSession = null; parkWebWindow(); audioStop(); }
  window.HitsterMusicSettings = { waitForPauseCommand:()=>mediaPauseQueue, pauseHelperAvailable, stopReceiver, mount, syncGame, getTurnTiming, beginWindowRevealFade, endTurnPlayback, helperTrackRequested, getPlaybackMode: mode, mountWindowLobby, syncWindowGame, syncWindowLobby, getWindowRequestId: () => mount.getRequestId?.() };
})();
