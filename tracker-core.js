// Gemeinsamer Kern aller drei Tracker-Seiten (Trio, Duo, Solo).
// Reihenfolge der Skripte: site-config, pokedata, gamedata, layout, tracker-core,
// pokeinfo, dann soullink-core (Trio/Duo) bzw. solo-core.
//
//   1. Ausgabe absichern    2. Anmelden + Start    3. Schreiben
//   4. Runs: ansehen/aktivieren    5. Ordner    6. Daten vereinheitlichen
//   7. Live-Daten auswerten (Map, Kampf, Tod, Orden)    8. Anzeige-Helfer

// ══ 1. AUSGABE ABSICHERN ══
// Alles aus der Datenbank kann von Fremden stammen. Text kommt darum nur ueber
// esc() ins HTML, Argumente fuer onclick="..." nur ueber jsArg().
function esc(v) {
  return String(v ?? '').replace(/[&<>"'`]/g, c => '&#' + c.charCodeAt(0) + ';');
}
function jsArg(v) { return esc(JSON.stringify(String(v ?? ''))); }

// ══ 2. ANMELDEN + START ══
// Vor dem Anmelden wird nichts geladen und nichts geschrieben.
let db = null;
let _unlock = null;

function startWhenUnlocked(boot) {
  firebase.initializeApp(SITE.firebase);
  const screen = document.getElementById('password-screen');
  const input = document.getElementById('pw-input');
  let started = false;
  _unlock = () => {
    screen.style.display = 'none';
    if (started) return;
    started = true;
    db = firebase.database();
    boot();
  };
  if (SITE.login.email) {
    firebase.auth().onAuthStateChanged(user => {
      if (user) return _unlock();
      screen.style.display = 'flex';
      input.focus();
    });
  } else if (localStorage.getItem(SITE.storage + '_pw') === SITE.login.password) {
    _unlock();
  } else {
    input.focus();
  }
}

async function checkPassword() {
  const input = document.getElementById('pw-input');
  const error = document.getElementById('pw-error');
  const fail = text => { error.textContent = text; error.style.display = 'block'; input.value = ''; input.focus(); };
  if (SITE.login.email) {
    try { await firebase.auth().signInWithEmailAndPassword(SITE.login.email, input.value); }
    catch (e) {
      fail(e && e.code === 'auth/network-request-failed' ? 'Keine Verbindung'
         : e && e.code === 'auth/too-many-requests' ? 'Zu viele Versuche — kurz warten' : 'Falsches Passwort');
    }
    return;
  }
  if (input.value !== SITE.login.password) return fail('Falsches Passwort');
  localStorage.setItem(SITE.storage + '_pw', input.value);
  _unlock();
}

// ══ 3. SCHREIBEN ══
// Regel: immer nur die geaenderten Felder per update(). Nie den ganzen Run
// zurueckschreiben — damit wurden Aenderungen anderer Spieler ueberschrieben.
function runsRef()    { return db.ref(SITE.paths.runs); }
function foldersRef() { return db.ref(SITE.paths.folders); }
function runRef(id)   { return db.ref(SITE.paths.data + id); }

function writeFailed(e) {
  console.warn('[Tracker] Speichern fehlgeschlagen', e);
  const el = document.getElementById('write-error');
  if (!el) return;
  el.textContent = e && /permission/i.test(e.code || e.message || '')
    ? 'Nicht gespeichert: keine Berechtigung. Bitte neu anmelden.'
    : 'Nicht gespeichert — bitte Verbindung prüfen.';
  el.style.display = 'block';
  clearTimeout(writeFailed.timer);
  writeFailed.timer = setTimeout(() => { el.style.display = 'none'; }, 6000);
}

function runUpdate(upd, runId = currentRunId) {
  if (!runId || !Object.keys(upd).length) return;
  runRef(runId).update(upd).catch(writeFailed);
}

// Getippter Text: erst schreiben, wenn kurz Ruhe ist. Der Run wird beim Tippen
// festgehalten, damit ein schneller Run-Wechsel nichts im falschen Run ablegt.
// `extra` geht im selben Schreibvorgang mit (z. B. die Route eines Encounters).
const _pendingWrites = new Map();
function writeSoon(path, value, extra) {
  const runId = currentRunId, key = runId + '|' + path;
  const old = _pendingWrites.get(key);
  if (old) clearTimeout(old.timer);
  const send = () => { _pendingWrites.delete(key); runUpdate({ ...extra, [path]: value }, runId); };
  _pendingWrites.set(key, { send, timer: setTimeout(send, 400) });
}
function flushWrites() {
  for (const w of [..._pendingWrites.values()]) { clearTimeout(w.timer); w.send(); }
}

// Route aendern. Hat der Run in der Datenbank noch keine Routenliste, gehen Name
// und Art aller Routen einmal mit — ein einzelnes "routes/5/done" wuerde sonst
// eine Liste ohne Namen hinterlassen. Haken und Notizen anderer bleiben stehen.
function putRoute(upd, idx, field, value) {
  data.routes[idx][field] = value;
  if (!_routesComplete) data.routes.forEach((r, i) => {
    for (const k of ['name', 'type', 'method']) upd[`routes/${i}/${k}`] = r[k];
  });
  upd[`routes/${idx}/${field}`] = value;
  return upd;
}
function markRouteDone(upd, routeName) {
  const idx = data.routes.findIndex(r => r.name === routeName);
  if (idx === -1 || data.routes[idx].done) return;
  putRoute(upd, idx, 'done', true);
  console.log('[AutoTracker] ✅ Route abgehakt:', routeName);
}
function toggleRoute(i) {
  runUpdate(putRoute({}, i, 'done', !data.routes[i].done));
  render();
}
function updateRoute(i, val) {
  if (_routesComplete) { data.routes[i].note = val; writeSoon(`routes/${i}/note`, val); }
  else runUpdate(putRoute({}, i, 'note', val));
}
function toggleGym(i) {
  data.gymState[i] = !data.gymState[i];
  runUpdate({ [`gymState/${i}`]: data.gymState[i] });
  render();
}

// ══ 4. RUNS: ANSEHEN / AKTIVIEREN ══
// Aktiv = der eine Run, in den die Bridges aller Spieler schreiben.
// Ansehen aendert daran nichts und betrifft nur diesen Browser.
let data = null;
let currentRunId = null;       // was diese Seite zeigt
let activeRunId = null;        // was in der Datenbank aktiv ist
let _viewPinned = false;       // true: Nutzer hat bewusst einen anderen Run geoeffnet
let _runSub = null;
let _dataReady = false;
let _routesComplete = false;
let _runsMeta = {};
let _runsLoaded = false;
let _activeLoaded = false;
let _folders = {};
let _selectedFolder = '__all__';   // '__all__' | null (ohne Ordner) | Ordner-ID
const _folderDragState = { runId: null };
let _globalMap = { mapIdToRoute: {}, players: {} };
let _globalLoaded = false;
let _serverTimeOffset = 0;

function startTracker() {
  data = normalizeRun(null);
  db.ref('.info/serverTimeOffset').on('value', s => { _serverTimeOffset = s.val() || 0; });
  foldersRef().on('value', s => {
    _folders = s.val() || {};
    if (_selectedFolder && _selectedFolder !== '__all__' && !_folders[_selectedFolder]) _selectedFolder = '__all__';
    renderHeader(); renderFolderBar(); renderFolderSettings(); renderRunList();
  });
  runsRef().on('value', s => {
    _runsMeta = s.val() || {};
    _runsLoaded = true;
    followActiveRun();
    renderHeader(); renderFolderBar(); renderRunList();
  });
  db.ref(SITE.paths.global).on('value', s => {
    _globalMap = Object.assign({ mapIdToRoute: {}, players: {} }, s.val());
    _globalLoaded = true;
    renderHeader();
    render();
  });
  db.ref(SITE.paths.active).on('value', s => {
    const id = s.val();
    activeRunId = typeof id === 'string' && id ? id : null;
    _activeLoaded = true;
    if (activeRunId === currentRunId) _viewPinned = false;
    followActiveRun();
    renderHeader(); renderRunList();
    render();
  });
  window.addEventListener('pagehide', flushWrites);
  // Solange jemand in einem Bereich tippt, wird der nicht neu gebaut — danach nachholen.
  document.addEventListener('focusout', () => setTimeout(render, 50));
  setInterval(refreshAges, 1000);
  setTimeout(() => {
    const el = document.getElementById('loading-text');
    if (el) el.textContent = 'Keine Verbindung zur Datenbank …';
  }, 12000);
}

function newestRun() {
  return Object.entries(_runsMeta).sort((a, b) => ((b[1] || {}).created || 0) - ((a[1] || {}).created || 0))
    .map(e => e[0])[0] || null;
}

// Zeigt den aktiven Run, solange der Nutzer nicht selbst einen anderen offen hat.
function followActiveRun() {
  if (!_activeLoaded || _viewPinned) return;
  if (activeRunId) return openRun(activeRunId);
  if (!_runsLoaded) return;
  const id = newestRun();
  if (id) openRun(id);
  else showLoading(false);
}

function openRun(id) {
  if (id === currentRunId && _runSub) return;
  // Angefangene Eingaben gehoeren noch zum alten Run: erst abschliessen.
  if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
  flushWrites();
  if (_runSub) _runSub.ref.off('value', _runSub.cb);
  currentRunId = id;
  _dataReady = false;
  data = normalizeRun(null);
  // Bis die Daten da sind, nichts bedienbar: Eingaben gingen sonst an falsche Stellen.
  showLoading(true);
  const ref = runRef(id);
  const cb = snap => {
    data = normalizeRun(snap.val());
    _dataReady = true;
    renderHeader();
    render();
    showLoading(false);
  };
  _runSub = { ref, cb };
  ref.on('value', cb);
}

function showLoading(on) {
  document.getElementById('loading-overlay').style.display = on ? 'flex' : 'none';
}

// Automatik (Encounter, Fang, Tod, Orden) laeuft nur im aktiven Run. In einem
// alten Run, den man nur ansieht, darf sich nichts von selbst aendern.
function autoEnabled() {
  return _dataReady && !!activeRunId && currentRunId === activeRunId;
}

function viewRun(id) {
  _viewPinned = id !== activeRunId;
  openRun(id);
  renderHeader(); renderRunList(); render();
  hideRunOverview();
}

function runHasLiveData(run) {
  return !!run && Object.keys(run).some(k => k.startsWith('autoTeam') && ((run[k] || {}).team || run[k].box));
}

function activateRun(id) {
  if (id === activeRunId) return viewRun(id);
  runRef(id).once('value', snap => {
    const name = (_runsMeta[id] || {}).name || id;
    if (runHasLiveData(snap.val()) &&
        !confirm(`"${name}" für alle aktivieren?\n\nDie Bridges aller Spieler schreiben ab dann in diesen Run und ersetzen das Team, das dort gespeichert ist.\n\nNur zum Ansehen reicht ein Klick auf den Namen.`)) return;
    setActiveRun(id);
  });
}

function setActiveRun(id) {
  _viewPinned = false;
  db.ref(SITE.paths.active).set(id).catch(writeFailed);
  hideRunOverview();
}

function createRun() {
  const input = document.getElementById('new-run-name');
  const name = input.value.trim();
  if (!name) return;
  const id = SITE.runPrefix + Date.now();
  const meta = { name, created: Date.now() };
  if (_selectedFolder && _selectedFolder !== '__all__') meta.folder = _selectedFolder;
  runsRef().child(id).set(meta).catch(writeFailed);   // zuerst: die DB-Regeln lassen nur gelistete Runs zu
  runRef(id).set({ routes: initRoutes() }).catch(writeFailed);
  input.value = '';
  setActiveRun(id);
}

function deleteRun(id) {
  const name = (_runsMeta[id] || {}).name || id;
  if (!confirm(`Run "${name}" wirklich löschen? Alle Daten gehen verloren.${
    id === activeRunId ? '\n\nEr ist gerade aktiv. Danach ist kein Run aktiv, bis du einen aktivierst oder anlegst.' : ''}`)) return;
  if (id === currentRunId) { _viewPinned = false; _pendingWrites.clear(); }
  // Aktiv-Marke zuerst: sonst schreiben die Bridges den Run gleich wieder neu an.
  if (id === activeRunId) db.ref(SITE.paths.active).remove().catch(writeFailed);
  runRef(id).remove().catch(writeFailed);
  runsRef().child(id).remove().catch(writeFailed);
  if (id === currentRunId) {
    const next = activeRunId && activeRunId !== id ? activeRunId : newestRun();
    if (next && next !== id) openRun(next);
  }
}

function renameRun(id) {
  const name = prompt('Neuer Name:', (_runsMeta[id] || {}).name || '');
  if (name && name.trim()) runsRef().child(id).update({ name: name.trim() }).catch(writeFailed);
}

function showRunOverview() {
  document.getElementById('run-overview-modal').style.display = 'flex';
  renderFolderBar(); renderFolderSettings(); renderRunList();
}
function hideRunOverview() {
  document.getElementById('run-overview-modal').style.display = 'none';
}

function renderRunList() {
  const list = document.getElementById('run-list');
  if (!list) return;
  const all = Object.entries(_runsMeta);
  const entries = (_selectedFolder === '__all__' ? all
      : all.filter(([, m]) => ((m && m.folder) || null) === _selectedFolder))
    .sort((a, b) => ((b[1] || {}).created || 0) - ((a[1] || {}).created || 0));
  if (!entries.length) {
    list.innerHTML = `<div style="color:var(--muted);font-size:13px;text-align:center;padding:16px;">${
      all.length ? 'Keine Runs in dieser Ansicht.' : 'Noch keine Runs. Erstelle deinen ersten!'}</div>`;
    return;
  }
  const badge = (text, color) => `<span style="font-size:9px;color:${color};font-family:'Press Start 2P',monospace;">${text}</span>`;
  list.innerHTML = entries.map(([id, meta]) => {
    meta = meta || {};
    const folder = _folders[meta.folder];
    const isActive = id === activeRunId, isShown = id === currentRunId;
    return `
      <div onclick="viewRun(${jsArg(id)})" draggable="true" ondragstart="onRunDragStart(event,${jsArg(id)})"
        title="Klicken: ansehen · Ziehen: in einen Ordner einsortieren"
        style="display:flex;justify-content:space-between;align-items:center;gap:10px;border-radius:6px;padding:12px 14px;cursor:pointer;
               border:1px solid ${isShown ? 'var(--accent)' : 'var(--border)'};background:${isShown ? 'rgba(79,195,247,0.08)' : 'var(--surface2)'};">
        <div style="min-width:0;">
          <div style="font-weight:700;font-size:14px;overflow:hidden;text-overflow:ellipsis;">⠿ ${esc(meta.name || id)}</div>
          <div style="font-size:11px;color:var(--muted);margin-top:3px;">${meta.created ? new Date(Number(meta.created)).toLocaleDateString('de-DE') : ''}${folder ? ` · 📁 ${esc(folder.name)}` : ''}</div>
        </div>
        <div style="display:flex;gap:8px;align-items:center;flex-shrink:0;">
          ${isShown && !isActive ? badge('ANSICHT', 'var(--muted)') : ''}
          ${isActive ? badge('AKTIV', 'var(--accent3)')
            : `<button onclick="event.stopPropagation();activateRun(${jsArg(id)})" title="Für alle aktivieren: die Bridges schreiben dann hier hinein"
                 style="background:none;border:1px solid var(--border);color:var(--text);border-radius:4px;cursor:pointer;font-size:11px;padding:4px 9px;">▶ Aktivieren</button>`}
          <button onclick="event.stopPropagation();renameRun(${jsArg(id)})" style="background:none;border:none;color:var(--muted);cursor:pointer;font-size:15px;padding:0 4px;" title="Umbenennen">✏️</button>
          <button onclick="event.stopPropagation();deleteRun(${jsArg(id)})" style="background:none;border:none;color:var(--muted);cursor:pointer;font-size:16px;padding:0 4px;" title="Löschen">🗑</button>
        </div>
      </div>`;
  }).join('');
}

// Hinweisleiste, wenn die Seite nicht den aktiven Run zeigt.
function renderRunBanner() {
  const el = document.getElementById('run-banner');
  if (!el) return;
  const btn = (label, fn) => `<button onclick="${fn}" style="background:var(--surface);border:1px solid var(--gold);color:var(--gold);border-radius:4px;padding:4px 10px;cursor:pointer;font-size:12px;">${label}</button>`;
  let html = '';
  if (_activeLoaded && currentRunId && currentRunId !== activeRunId) {
    html = activeRunId
      ? `👁 Du siehst einen anderen Run an. Automatik und Live-Daten laufen im aktiven Run „${esc((_runsMeta[activeRunId] || {}).name || activeRunId)}“. `
        + btn('Zum aktiven Run', `viewRun(${jsArg(activeRunId)})`)
      : '⏸ Gerade ist kein Run aktiv — die Bridges warten. ' + btn('Run wählen', 'showRunOverview()');
  } else if (_activeLoaded && _runsLoaded && !currentRunId) {
    html = 'Noch kein Run vorhanden. ' + btn('Run anlegen', 'showRunOverview()');
  }
  el.innerHTML = html;
  el.style.display = html ? 'block' : 'none';
}

// ══ 5. ORDNER ══
//   <folders>/{id} = { name, created, players:{ slot:{label} } }
//   <runs>/{runId}/folder = <folderId>
function createFolder() {
  const name = prompt('Name des Ordners:');
  if (!name || !name.trim()) return;
  const id = 'f_' + Date.now();
  _selectedFolder = id;
  _folders[id] = { name: name.trim(), created: Date.now() };
  foldersRef().child(id).set(_folders[id]).catch(writeFailed);
}

function selectFolder(id) {
  _selectedFolder = id;
  renderFolderBar(); renderFolderSettings(); renderRunList();
}

function renameFolder(id) {
  const f = _folders[id]; if (!f) return;
  const name = prompt('Neuer Ordnername:', f.name || '');
  if (name && name.trim()) foldersRef().child(id).update({ name: name.trim() }).catch(writeFailed);
}

function deleteFolder(id) {
  const f = _folders[id]; if (!f) return;
  const inside = Object.entries(_runsMeta).filter(([, m]) => m && m.folder === id);
  if (!confirm(`Ordner "${f.name}" löschen?${inside.length ? `\n\nDie ${inside.length} Run(s) darin bleiben erhalten und liegen danach wieder ohne Ordner.` : ''}`)) return;
  const upd = {};
  inside.forEach(([rid]) => { upd[`${rid}/folder`] = null; });
  if (Object.keys(upd).length) runsRef().update(upd).catch(writeFailed);
  if (_selectedFolder === id) _selectedFolder = null;
  foldersRef().child(id).remove().catch(writeFailed);
}

function currentFolderId() {
  const m = _runsMeta[currentRunId];
  return (m && m.folder) || null;
}

function onRunDragStart(ev, runId) {
  _folderDragState.runId = runId;
  try { ev.dataTransfer.setData('text/plain', runId); } catch (e) {}
  ev.dataTransfer.effectAllowed = 'move';
}

function onFolderDragOver(ev, el) {
  ev.preventDefault();
  ev.dataTransfer.dropEffect = 'move';
  if (el) { el.style.borderColor = 'var(--accent)'; el.style.background = 'rgba(79,195,247,0.15)'; }
}

function onFolderDragLeave(ev, el) {
  if (el) { el.style.borderColor = ''; el.style.background = ''; }
  renderFolderBar();
}

function onFolderDrop(ev, folderId, el) {
  ev.preventDefault();
  let runId = '';
  try { runId = ev.dataTransfer.getData('text/plain'); } catch (e) {}
  runId = runId || _folderDragState.runId;
  _folderDragState.runId = null;
  if (el) { el.style.borderColor = ''; el.style.background = ''; }
  if (!runId || !_runsMeta[runId]) { renderFolderBar(); return; }
  runsRef().child(runId).update({ folder: folderId }).catch(writeFailed);
}

function renderFolderBar() {
  const bar = document.getElementById('folder-bar');
  if (!bar) return;
  const countIn = id => id === '__all__'
    ? Object.keys(_runsMeta).length
    : Object.values(_runsMeta).filter(m => m && (m.folder || null) === id).length;
  // id: '__all__' (alle) | null (ohne Ordner) | Ordner-ID. "Alle" ist kein Drop-Ziel.
  const chip = (id, label, icon) => {
    const active = _selectedFolder === id;
    const isDrop = id !== '__all__';
    const arg = id === '__all__' ? `'__all__'` : (id === null ? 'null' : jsArg(id));
    return `
      <div onclick="selectFolder(${arg})"
        ${isDrop ? `ondragover="onFolderDragOver(event,this)" ondragleave="onFolderDragLeave(event,this)" ondrop="onFolderDrop(event,${id === null ? 'null' : jsArg(id)},this)"` : ''}
        title="${isDrop ? 'Klicken zum Filtern · Run hierher ziehen' : 'Alle Runs zeigen'}"
        style="display:flex;align-items:center;gap:6px;white-space:nowrap;cursor:pointer;user-select:none;
               border:1px solid ${active ? 'var(--accent)' : 'var(--border)'};
               background:${active ? 'rgba(79,195,247,0.12)' : 'var(--surface2)'};
               color:${active ? 'var(--accent)' : 'var(--text)'};
               padding:5px 10px;border-radius:999px;font-size:12px;transition:border-color .15s,background .15s;">
        <span>${icon}</span><span>${esc(label)}</span>
        <span style="color:var(--muted);font-size:10px;">${countIn(id)}</span>
      </div>`;
  };
  const folderChips = Object.entries(_folders)
    .sort((a,b) => (a[1].created||0)-(b[1].created||0))
    .map(([id, f]) => chip(id, f.name || 'Ordner', '📁')).join('');
  bar.innerHTML =
    chip('__all__', 'Alle', '🗂') +
    chip(null, 'Ohne Ordner', '📄') +
    folderChips +
    `<div onclick="createFolder()" title="Neuen Ordner anlegen"
       style="white-space:nowrap;cursor:pointer;user-select:none;border:1px dashed var(--border);
              color:var(--muted);padding:5px 10px;border-radius:999px;font-size:12px;">+ Ordner</div>`;
}

// Panel unter der Leiste: Ordner umbenennen/loeschen, bei Trio/Duo auch Spielernamen.
function renderFolderSettings() {
  const box = document.getElementById('folder-settings');
  if (!box || isTypingIn(box)) return;
  const id = _selectedFolder, f = id && _folders[id];
  if (!f) { box.innerHTML = ''; return; }
  const fp = f.players || {};
  const inputs = SITE.players.length < 2 ? '' : `
      <div style="font-size:11px;color:var(--muted);margin:10px 0 8px;">Spielernamen für alle Runs in diesem Ordner (leer = Standard):</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">${SITE.players.map((p, i) => `
        <div style="display:flex;flex-direction:column;gap:3px;flex:1;min-width:120px;">
          <label style="font-size:10px;color:var(--muted);">Spieler ${i + 1}</label>
          <input type="text" value="${esc((fp[p.slot] || {}).label)}" placeholder="Spieler ${i + 1}"
            onchange="setFolderPlayer(${jsArg(id)},'${p.slot}',this.value)"
            style="background:var(--surface2);border:1px solid ${p.color}55;color:var(--text);padding:6px 9px;border-radius:4px;font-family:'Exo 2',sans-serif;font-size:12px;width:100%;">
        </div>`).join('')}</div>`;
  box.innerHTML = `
    <div style="border:1px solid var(--border);border-radius:8px;padding:12px 14px;margin-bottom:14px;background:var(--surface2);">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;">
        <div style="font-weight:700;font-size:13px;">📁 ${esc(f.name || 'Ordner')}</div>
        <div style="display:flex;gap:6px;">
          <button onclick="renameFolder(${jsArg(id)})" style="background:none;border:none;color:var(--muted);cursor:pointer;font-size:14px;" title="Ordner umbenennen">✏️</button>
          <button onclick="deleteFolder(${jsArg(id)})" style="background:none;border:none;color:var(--muted);cursor:pointer;font-size:15px;" title="Ordner löschen">🗑</button>
        </div>
      </div>${inputs}
    </div>`;
}

// ══ 6. DATEN VEREINHEITLICHEN ══
// Firebase kennt keine Listen: Luecken kommen als null oder die ganze Liste als
// Objekt an, leere Listen fehlen ganz. Statt das ueberall abzufangen, wird jeder
// Stand EINMAL beim Empfang geradegezogen. Danach gilt: routes/encounters/links
// sind Listen ohne Luecken, gymState ist ein Objekt.
// Jeder Eintrag merkt sich seinen Schluessel in der Datenbank als _k (unsichtbar
// beim Speichern) — geschrieben wird immer dorthin, nie nach Listenposition.
function withKey(obj, key) {
  Object.defineProperty(obj, '_k', { value: String(key), enumerable: false, configurable: true });
  return obj;
}

function dbList(v) {
  if (!v || typeof v !== 'object') return [];
  const isNum = k => /^\d+$/.test(k);
  return Object.keys(v).filter(k => v[k] && typeof v[k] === 'object')
    .sort((a, b) => isNum(a) && isNum(b) ? a - b : isNum(a) ? -1 : isNum(b) ? 1
      : (v[a].created || 0) - (v[b].created || 0) || (a < b ? -1 : 1))
    .map(k => withKey(v[k], k));
}

// Zahlen landen ohne esc() im HTML und muessen darum wirklich welche sein.
function num(v) {
  if (typeof v === 'string' && v !== '') v = Number(v);
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}
function cleanMon(m) {
  for (const k of ['pid', 'species', 'level', 'curHP', 'maxHP', 'item', 'ability', 'box', 'slot', 'otTid']) {
    if (m[k] != null) m[k] = num(m[k]);
  }
  m.moves = Object.values(m.moves || {}).map(num);
  return m;
}
function monList(v) { return Object.values(v || {}).filter(m => m && m.species).map(cleanMon); }

function cleanLive(at) {
  if (!at || typeof at !== 'object') return null;
  for (const k of ['team', 'box', 'enemyTeam']) at[k] = monList(at[k]);
  at.enemy = monList([at.enemy])[0] || null;
  for (const k of ['mapHeader', 'badges', 'serverAt', 'updatedAt']) if (at[k] != null) at[k] = num(at[k]);
  return at;
}

// id/pid-Felder eines Encounters oder Links (id, pid, linus_id, p1_pid2 ...)
function cleanIds(obj) {
  for (const k of Object.keys(obj)) if (/(^|_)(id|pid2?)$/.test(k) && obj[k] != null) obj[k] = num(obj[k]) ?? '';
  return obj;
}

function normalizeRun(val) {
  const d = val && typeof val === 'object' ? val : {};
  const base = initRoutes();
  const saved = Object.entries(d.routes || {}).filter(([, r]) => r);
  _routesComplete = saved.length > 0 && saved.every(([, r]) => r.name);
  if (_routesComplete) d.routes = saved.sort((a, b) => a[0] - b[0]).map(([, r]) => r);
  else {
    saved.forEach(([i, r]) => { if (base[i]) Object.assign(base[i], r); });
    d.routes = base;
  }
  _routesComplete = _routesComplete && saved.every(([k], i) => Number(k) === i);
  d.gymState = Object.assign({}, d.gymState);

  const old = dbList(d.encounters).map(cleanIds), used = new Set(old.map(e => e._k));
  const filled = e => Object.keys(e).some(k => /(^|_)id$/.test(k) && e[k]);
  d.encounters = d.routes.map((r, i) => {
    const hits = old.filter(e => e.route === r.name);
    const hit = hits.find(filled) || hits[0];
    if (hit) return Object.assign(hit, { ...emptyEncounter(r.name), ...hit });
    let key = i;
    while (used.has(String(key))) key += d.routes.length;
    used.add(String(key));
    return withKey(emptyEncounter(r.name), key);
  });
  SITE.players.forEach(p => { d[liveKey(p.slot)] = cleanLive(d[liveKey(p.slot)]); });
  SITE.players.forEach(p => { Object.values((d[logKey(p.slot)] || {}).ko || {}).forEach(m => m && cleanMon(m)); });
  return normalizeSite(d);
}

// Felder eines Encounters zum Speichern vormerken. Die Route geht immer mit:
// an ihr wird der Eintrag beim naechsten Laden wiedererkannt.
function putEncounter(upd, enc, fields) {
  upd[`encounters/${enc._k}/route`] = enc.route;
  for (const k in fields) {
    enc[k] = fields[k];
    upd[`encounters/${enc._k}/${k}`] = fields[k];
  }
  return upd;
}

// ══ 7. LIVE-DATEN AUSWERTEN ══
function liveKey(slot) { return SITE.key === 'solo' ? 'autoTeam' : 'autoTeam_' + slot; }
function logKey(slot)  { return SITE.key === 'solo' ? 'log' : 'log_' + slot; }
function liveOf(slot)  { return data[liveKey(slot)] || null; }
function monsOf(slot)  { const at = liveOf(slot); return at ? [...at.team, ...at.box] : []; }

function getMapMappings() { return _globalMap.mapIdToRoute || {}; }

function autoMapKey(at) {
  if (!at) return null;
  if (at.mapHeader != null && at.mapHeader > 0) return String(at.mapHeader);
  const parts = [at.mapId, at.mapSubId, at.mapDetailId, at.biomePtr].filter(v => v != null);
  return parts.length ? parts.join('_') : null;
}

function assignMap(slot) {
  const sel = document.getElementById('live-route-' + slot);
  const key = autoMapKey(liveOf(slot));
  if (!sel || !sel.value || !key) return;
  _globalMap.mapIdToRoute[key] = sel.value;
  db.ref(`${SITE.paths.global}/mapIdToRoute/${key}`).set(sel.value).catch(writeFailed);
}
function deleteMapping(key) {
  if (!key) return;
  delete _globalMap.mapIdToRoute[key];
  db.ref(`${SITE.paths.global}/mapIdToRoute/${key}`).remove().catch(writeFailed);
  renderMapMappingsList();
}

// Trainer-Kampf? Zuerst zaehlt battleType aus der Lua. Sonst: Mindestens ein
// Gegner traegt eine fremde Trainer-ID (zwei Gegner allein heisst nichts —
// im dunklen Gras gibt es wilde Doppelkaempfe).
function isTrainerBattle(at) {
  if (!at) return false;
  if (at.battleType) return at.battleType === 'trainer';
  const mons = (at.enemyTeam || []).length ? at.enemyTeam : at.enemy ? [at.enemy] : [];
  const own = ((at.team || [])[0] || {}).otTid;
  return mons.some(m => m && m.otTid && m.otTid !== own);
}

// Wie viele Begegnungen am Anfang einer Route nicht zaehlen (Chereens Felilou).
const TUTORIAL_SKIP = { 'Route 19': 1 };

// Noch nicht verbuchte wilde Begegnungen eines Spielers.
// Quelle ist das Protokoll der Bridge (log_<slot>/enc): so geht auch dann nichts
// verloren, wenn waehrend des Kampfes keine Seite offen war oder die Map erst
// spaeter einer Route zugeordnet wird. Verbuchte Eintraege werden geloescht.
// Aeltere Bridges schreiben kein Protokoll (at.bridge fehlt) — dann zaehlt der
// Gegner, der gerade im Speicher steht.
const _lastEnemySeen = {};
function openEncounters(slot) {
  const at = liveOf(slot);
  const out = Object.entries((data[logKey(slot)] || {}).enc || {})
    .filter(([, e]) => e && typeof e === 'object' && e.species)
    .map(([pid, e]) => ({ slot, logged: true, pid: Number(pid), pid2: e.pid2 || null, species: e.species,
                          mapKey: e.map ? String(e.map) : null, at: e.at || 0 }));
  const en = at && !at.bridge && at.enemy;
  if (en && en.pid && !isTrainerBattle(at)) {
    // Gleiche PID auf anderer Map = Rest des letzten Kampfes im Speicher.
    const mapKey = autoMapKey(at), last = _lastEnemySeen[slot];
    if (!last || last.pid !== en.pid || last.mapKey === mapKey) {
      _lastEnemySeen[slot] = { pid: en.pid, mapKey };
      const partner = at.enemyTeam.find(m => m.pid && m.pid !== en.pid);
      out.push({ slot, logged: false, pid: en.pid, pid2: partner ? partner.pid : null, species: en.species, mapKey, at: Infinity });
    }
  }
  return out;
}

// Offene Begegnungen aller Spieler in der Reihenfolge verbuchen, in der sie
// passiert sind. Die Seite liefert:
//   taken(enc, slot)     Platz schon belegt?
//   isDupe(species)      zaehlt nach der Dupes-Regel nicht?
//   book(upd, enc, c)    Begegnung eintragen
//   after()              nach jedem Eintrag (Fang pruefen — wichtig fuer Dupes)
const _dupeSeen = new Set();
function bookEncounters({ taken, isDupe, book, after }) {
  const list = SITE.players.flatMap(p => openEncounters(p.slot)).sort((a, b) => a.at - b.at);
  for (const c of list) {
    const route = c.mapKey && getMapMappings()[c.mapKey];
    if (!route && c.mapKey) continue;             // Map noch unbekannt: bleibt liegen
    const enc = route && data.encounters.find(e => e.route === route);
    const upd = {};
    if (enc && !taken(enc, c.slot)) {
      const skip = TUTORIAL_SKIP[route] || 0;
      const skipped = skip ? tutorialSkips(c.slot, route) : [];
      if (skipped.includes(c.pid)) { /* dieser Kampf ist schon uebersprungen */ }
      else if (skipped.length < skip) {
        upd[tutorialPath(c.slot, route)] = setTutorialSkips(c.slot, route, [...skipped, c.pid]);
        console.log('[AutoTracker] ⏭ Tutorial übersprungen:', route);
      } else if (isDupe(c.species)) {
        if (!_dupeSeen.has(c.pid)) console.log('[AutoTracker] ⏭ Dupe übersprungen:', route, '→', pokeName(c.species));
        _dupeSeen.add(c.pid);
      } else {
        book(upd, enc, c);
        console.log('[AutoTracker] Encounter:', c.slot, route, '→', pokeName(c.species));
      }
    }
    if (c.logged) { delete data[logKey(c.slot)].enc[c.pid]; upd[`${logKey(c.slot)}/enc/${c.pid}`] = null; }
    if (Object.keys(upd).length) { runUpdate(upd); after(); }
  }
}
function tutorialPath(slot, route) {
  return SITE.key === 'solo' ? `tutorialSkippedPids/${route}` : `tutorialSkippedPids/${slot}/${route}`;
}
function tutorialSkips(slot, route) {
  const t = data.tutorialSkippedPids || {};
  return Object.values((SITE.key === 'solo' ? t : t[slot] || {})[route] || {}).map(Number);
}
function setTutorialSkips(slot, route, list) {
  const t = data.tutorialSkippedPids = data.tutorialSkippedPids || {};
  (SITE.key === 'solo' ? t : t[slot] = t[slot] || {})[route] = list;
  return list;
}

// Gefallene Pokemon eines Spielers als Map PID -> {species, nick, level}.
// Auch hier zaehlt das Protokoll der Bridge (log_<slot>/ko): ein K.o., das vor
// dem naechsten Blick auf die Seite geheilt wurde, geht so nicht verloren.
// "revived" haelt fest, was von Hand wiederbelebt wurde — solange es noch mit
// 0 KP im Team steht, soll es nicht sofort wieder als tot gelten.
function faintedMons(slot) {
  const at = liveOf(slot), revived = data.revived || {}, out = new Map();
  for (const [pid, m] of Object.entries((data[logKey(slot)] || {}).ko || {})) if (m && !revived[pid]) out.set(Number(pid), m);
  if (at && !at.bridge) for (const m of monsOf(slot)) if (m.pid && m.curHP === 0 && !revived[m.pid]) out.set(m.pid, m);
  return out;
}
function putRevived(upd, slot, pid) {
  if (!pid) return;
  upd[`revived/${pid}`] = true;
  upd[`${logKey(slot)}/ko/${pid}`] = null;
}
function clearRevived() {
  const upd = {};
  for (const p of SITE.players) for (const m of monsOf(p.slot)) {
    if (!(m.curHP > 0) || !(data.revived || {})[m.pid]) continue;
    delete data.revived[m.pid];
    upd[`revived/${m.pid}`] = null;
    upd[`${logKey(p.slot)}/ko/${m.pid}`] = null;
  }
  runUpdate(upd);
}

// Orden-Bitfeld nur uebernehmen, wenn es zum Team passt. Beim Start der ROM
// steht an der Stelle Muell — damit galten in vielen Runs alle 8 Orden als
// geholt. Orden gibt es in Schwarz 2 der Reihe nach, gueltig sind also nur
// 0, 1, 3, 7, 15 ...; dazu ein Mindest-Level, weit unter den Arenaleitern.
const BADGE_MIN_LEVEL = [0, 6, 9, 12, 15, 18, 22, 26, 28];
function plausibleBadges(at) {
  const b = at && at.badges;
  if (typeof b !== 'number' || b < 1 || b > 255 || (b & (b + 1)) !== 0) return 0;
  const count = Math.round(Math.log2(b + 1));
  const top = Math.max(0, ...[...at.team, ...at.box].map(m => m.level || 0));
  return at.team.length && top >= BADGE_MIN_LEVEL[count] ? b : 0;
}
function autoTickBadges() {
  // Bei mehreren Spielern zaehlt ein Orden, sobald ihn einer hat.
  const bits = SITE.players.reduce((n, p) => n | plausibleBadges(liveOf(p.slot)), 0);
  const upd = {};
  for (let i = 0; i < 8; i++) {
    if ((bits & (1 << i)) && !data.gymState[i]) { data.gymState[i] = true; upd[`gymState/${i}`] = true; }
  }
  runUpdate(upd);
}

// ══ 8. ANZEIGE-HELFER ══
// Tippt der Nutzer gerade in `box`? Dann darf dieser Teil nicht neu gebaut
// werden, sonst gehen Fokus und Eingabe verloren. Nur dieser Teil: frueher
// hielt ein Klick in irgendein Suchfeld die ganze Seite samt Automatik an.
function isTypingIn(box) {
  const a = document.activeElement;
  if (!a || !box || !box.contains(a)) return false;
  return a.tagName === 'SELECT' || a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && a.type !== 'checkbox');
}

let _rendering = false, _renderAgain = false;
// Firebase meldet eigene Aenderungen sofort zurueck, also noch waehrend render()
// laeuft. Statt sich zu verschachteln, wird danach einfach noch einmal gezeichnet.
function render() {
  if (!data) return;
  if (_rendering) { _renderAgain = true; return; }
  _rendering = true;
  try {
    for (let i = 0; i < 5; i++) {
      _renderAgain = false;
      if (autoEnabled()) runAutomation();
      renderSite();
      if (!_renderAgain) break;
    }
  } finally { _rendering = false; }
}

function showTab(name) {
  document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
  document.getElementById('tab-' + name).classList.add('active');
  render();
}

function serverNow() { return Date.now() + _serverTimeOffset; }

function liveAgeSeconds(at) {
  if (!at) return null;
  if (at.serverAt) return Math.max(0, Math.round((serverNow() - at.serverAt) / 1000));
  // Fallback fuer alte Bridge-Staende ohne serverAt (PC-Uhr vs. Browser-Uhr).
  if (at.updatedAt) return Math.max(0, Math.round((Date.now() - at.updatedAt) / 1000));
  return null;
}

function liveAgeLabel(at) {
  const age = liveAgeSeconds(at);
  if (age == null) return '–';
  if (age < 10)  return '<span style="color:#a5d6a7;">live</span>';
  if (age < 60)  return `${age}s alt`;
  if (age < 600) return `<span style="color:#ffd54f;">${age}s alt</span>`;
  return `<span style="color:#ef5350;">offline (${age < 7200 ? Math.round(age / 60) + ' min' : age < 172800 ? Math.round(age / 3600) + ' h' : Math.round(age / 86400) + ' Tage'})</span>`;
}

// "live" / "12s alt" laeuft weiter, auch wenn nichts Neues ankommt.
function ageTag(slot) { return `<span data-age="${slot}">${liveAgeLabel(liveOf(slot))}</span>`; }
function refreshAges() {
  document.querySelectorAll('[data-age]').forEach(el => { el.innerHTML = liveAgeLabel(liveOf(el.dataset.age)); });
}

// Bereich neu bauen — nur wenn sich etwas geaendert hat: Live-Daten kommen jede
// Sekunde. Eine noch nicht bestaetigte Routen-Auswahl bleibt erhalten.
function rebuild(box, html) {
  if (box._html === html || isTypingIn(box)) return;
  box._html = html;
  const kept = [...box.querySelectorAll('select[id]')].map(s => [s.id, s.value]);
  box.innerHTML = html;
  for (const [id, value] of kept) {
    const sel = document.getElementById(id);
    if (sel && value) sel.value = value;
  }
}

function renderRoutes() {
  rebuild(document.getElementById('route-body'), data.routes.map((r, i) => `
    <tr>
      <td class="route-name">${esc(r.name)}</td>
      <td style="color:var(--muted);font-size:12px;">${esc(r.type)}</td>
      <td style="color:var(--muted);font-size:12px;">${esc(r.method)}</td>
      <td>
        <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
          <input type="checkbox" ${r.done ? 'checked' : ''} onchange="toggleRoute(${i})" style="accent-color:var(--accent3);width:16px;height:16px;">
          <span style="font-size:12px;color:${r.done ? 'var(--accent3)' : 'var(--muted)'};">${r.done ? 'Erledigt' : 'Offen'}</span>
        </label>
      </td>
      <td><input type="text" value="${esc(r.note)}" placeholder="Notiz..." oninput="updateRoute(${i},this.value)" style="background:transparent;border:none;color:var(--text);font-family:'Exo 2',sans-serif;font-size:13px;width:100%;"></td>
    </tr>`).join(''));
}

// Treffer der Encounter-Suche kurz hervorheben und zum ersten springen
function highlightEncounters(hits, name) {
  const rows = document.querySelectorAll('#encounter-body tr');
  rows.forEach(r => r.classList.remove('enc-highlight'));
  const found = [...rows].filter((r, i) => hits[i]);
  if (!found.length) return alert(`Kein Encounter mit ${name} oder seiner Entwicklungslinie gefunden.`);
  found.forEach(r => r.classList.add('enc-highlight'));
  found[0].scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function renderGyms() {
  rebuild(document.getElementById('gym-grid'), GYMS.map((g, i) => `
    <div class="gym-card">
      <div class="gym-number">${g.label || ('GYM ' + g.num)}</div>
      <div class="gym-name">${g.name}</div>
      ${(g.leader || g.type) ? `<div class="gym-leader">${[g.leader, g.type].filter(Boolean).join(' · ')}</div>` : ''}
      <div class="gym-lvlcap">Lv. ${g.lvl}</div>
      ${g.badge ? `<div class="gym-badge">${g.badge}</div>` : ''}
      <div class="gym-check">
        <input type="checkbox" id="gym-${i}" ${data.gymState[i] ? 'checked' : ''} onchange="toggleGym(${i})">
        <label for="gym-${i}">✓ Besiegt</label>
      </div>
    </div>`).join(''));
}

// Auswahl "welche Route ist das?" fuer eine noch unbekannte Map
function mapBanner(slot, mapKey) {
  return `
    <div style="background:rgba(255,213,79,0.08);border:1px solid rgba(255,213,79,0.4);border-radius:5px;padding:8px;font-size:11px;">
      <div style="margin-bottom:5px;">🗺️ Map <strong>${esc(mapKey)}</strong> unbekannt</div>
      <div style="display:flex;gap:4px;">
        <select id="live-route-${slot}" style="flex:1;min-width:100px;background:var(--surface2);border:1px solid var(--border);color:var(--text);padding:3px 6px;border-radius:3px;font-family:'Exo 2',sans-serif;font-size:11px;">
          <option value="">– Route wählen –</option>
          <option value="__ignore__">(ignorieren)</option>
          ${data.routes.map(r => `<option value="${esc(r.name)}">${esc(r.name)}</option>`).join('')}
        </select>
        <button onclick="assignMap('${slot}')" style="background:var(--accent);border:none;color:var(--bg);padding:3px 8px;border-radius:3px;font-size:11px;font-weight:700;cursor:pointer;">OK</button>
      </div>
    </div>`;
}

function mapLabel(at) {
  const key = autoMapKey(at), route = key && getMapMappings()[key];
  if (!key) return '–';
  if (!route) return esc(key);
  return route === '__ignore__' ? `${esc(key)} <span style="color:var(--muted);">· ignoriert</span>`
    : `${esc(key)} · <span style="color:var(--accent3);">${esc(route)}</span>`;
}

function showMapMappings() {
  document.getElementById('mapmap-modal').style.display = 'flex';
  renderMapMappingsList();
}
function hideMapMappings() {
  document.getElementById('mapmap-modal').style.display = 'none';
}
function renderMapMappingsList() {
  const list = document.getElementById('mapmap-list');
  if (!list) return;
  const entries = Object.entries(getMapMappings());
  if (!entries.length) {
    list.innerHTML = '<div style="color:var(--muted);text-align:center;padding:20px;font-size:13px;">Noch keine Zuordnungen vorhanden.</div>';
    return;
  }
  const here = {};                                 // mapKey -> wer gerade dort ist
  getPlayers().forEach(p => {
    const k = autoMapKey(liveOf(p.slot));
    if (k) (here[k] = here[k] || []).push(p.label);
  });
  entries.sort((a, b) => (here[a[0]] ? 0 : 1) - (here[b[0]] ? 0 : 1) || String(a[1]).localeCompare(String(b[1])));
  list.innerHTML = entries.map(([key, route]) => {
    const who = here[key], ignored = route === '__ignore__';
    return `
      <div style="display:flex;justify-content:space-between;align-items:center;background:var(--surface2);border:1px solid ${who ? 'var(--accent)' : 'var(--border)'};border-radius:6px;padding:10px 12px;">
        <div style="min-width:0;flex:1;margin-right:10px;">
          <div style="font-family:'Press Start 2P',monospace;font-size:8px;color:var(--muted);letter-spacing:1px;margin-bottom:3px;">${who ? '★ ' + esc(who.join(' + ')) + ' · ' : ''}${esc(key)}</div>
          <div style="font-size:13px;color:${ignored ? 'var(--muted)' : who ? 'var(--accent)' : 'var(--text)'};${ignored ? 'font-style:italic;' : 'font-weight:600;'}">${ignored ? '(ignoriert)' : esc(route)}</div>
        </div>
        <button onclick="deleteMapping(${jsArg(key)})" style="background:none;border:1px solid var(--dead);color:var(--dead);padding:4px 12px;border-radius:4px;font-size:11px;cursor:pointer;flex-shrink:0;">Löschen</button>
      </div>`;
  }).join('');
}

// ── Welche vier Attacken hat ein Pokémon auf diesem Level wirklich? ──
// Das Spiel geht das Lernset von unten nach oben durch und verdrängt die
// älteste Attacke, sobald ein fünfter Platz gebraucht wird. Eine bereits
// bekannte Attacke wird dabei übersprungen, nicht erneut gelernt.
//
// Unsicher wird es, wenn auf EINEM Level mehr als vier neue Attacken liegen:
// dann fällt ein Teil davon weg, und welcher, entscheidet allein die
// Reihenfolge innerhalb dieses Levels. Die stammt aus der Nachschlage-Quelle
// und ist dort nicht zugesichert — solche Level melden wir als unsicher,
// statt eine Auswahl vorzutäuschen.
// (Liegen vier oder weniger auf einem Level, passen sie immer alle hinein —
//  verdrängt werden dann nur ältere Attacken, die Auswahl bleibt eindeutig.)
function simulateMoveset(moves, level) {
  const byLevel = {};
  (moves || []).filter(m => m && m.level <= level)
               .forEach(m => { (byLevel[m.level] = byLevel[m.level] || []).push(m); });

  const held = [];                 // Namen der gehaltenen Attacken, in Lernreihenfolge
  const uncertainLevels = new Set();

  Object.keys(byLevel).map(Number).sort((a, b) => a - b).forEach(lvl => {
    const group = byLevel[lvl];
    const fresh = [];              // auf diesem Level wirklich neu Gelerntes
    group.forEach(m => {
      if (!held.includes(m.name) && !fresh.includes(m.name)) fresh.push(m.name);
    });
    if (fresh.length > 4) uncertainLevels.add(lvl);
    fresh.forEach(name => {
      held.push(name);
      if (held.length > 4) held.shift();
    });
  });
  return { held, heldSet: new Set(held), uncertainLevels };
}

// ── Starter dieses Runs ──
// Die drei zur Wahl stehenden Starter stammen aus der Randomizer-Logdatei und
// werden vom Starter-Programm hochgeladen — als NAMEN, nicht als Nummern.
// Aufgeloest wird hier, wo die Namenstabelle ohnehin liegt; so gibt es keine
// zweite Liste, die auseinanderlaufen koennte.
//
// `sets` ist eine Liste von { label, names }. Jeder Eintrag mit Namen wird als
// eigene Reihe gezeigt — jeder Spieler hat seine eigene randomisierte ROM und
// damit eigene Starter. Ohne `label` (Solo) entfaellt die Beschriftung.
// Bewusst NICHT zusammenfassen, wenn zwei zufaellig gleich sind: sonst saehe
// eine einzelne, noch nicht vollstaendige Reihe wie "die" Starter des Runs aus.
function renderStarterBox(boxId, sets, nameToId, spriteUrlFn, onClick) {
  const box = typeof document !== 'undefined' && document.getElementById(boxId);
  if (!box) return;
  const rows = (sets || []).filter(s => Array.isArray(s.names) && s.names.length);
  if (!rows.length) { box.style.display = 'none'; box.innerHTML = ''; return; }

  const chip = (name, i) => {
    const id = nameToId[name];
    const img = id
      ? `<img src="${spriteUrlFn(id)}" alt="" style="width:56px;height:56px;image-rendering:pixelated;">`
      : `<span style="font-size:26px;color:var(--muted);">?</span>`;
    const click = id ? ` onclick="${onClick}(${id},${jsArg(name)})"` : '';
    return `
      <div${click} title="${esc(name)}${id ? ' — anklicken für Details' : ' (unbekannter Name)'}"
        style="display:flex;flex-direction:column;align-items:center;gap:2px;min-width:74px;padding:8px 6px;
               background:var(--surface2);border:1px solid var(--border);border-radius:8px;
               ${id ? 'cursor:pointer;' : ''}transition:border-color .15s,transform .12s;"
        ${id ? `onmouseover="this.style.borderColor='var(--accent)';this.style.transform='translateY(-2px)';"
               onmouseout="this.style.borderColor='var(--border)';this.style.transform='';"` : ''}>
        <div style="font-family:'Press Start 2P',monospace;font-size:8px;color:var(--muted);">${i + 1}</div>
        ${img}
        <div style="font-size:11px;font-weight:700;text-align:center;">${esc(name)}</div>
      </div>`;
  };

  box.innerHTML = `
    <div style="background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:12px 14px;">
      <div style="font-family:'Press Start 2P',monospace;font-size:9px;color:var(--muted);letter-spacing:1px;margin-bottom:10px;">
        STARTER DIESES RUNS
      </div>
      ${rows.map(r => `
        ${r.label ? `<div style="font-size:11px;color:var(--muted);margin:6px 0 4px;">${esc(r.label)}</div>` : ''}
        <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;">
          ${r.names.map(chip).join('')}
        </div>`).join('')}
    </div>`;
  box.style.display = 'block';
}
