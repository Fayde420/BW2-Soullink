// Kern der Soullink-Seite (Trio und Duo). Was die beiden unterscheidet — Spieler,
// Farben, Datenbank — steht in site-config.js.
//
// Datenmodell je Run (nach normalizeRun):
//   encounters[]  { route, status, note, <slot>_id/_name/_pid/_pid2/_caught }
//   links[]       { route, killer, created, dead:{slot:bool}, <slot>_id/_name/_nick/_pid }
//   autoTeam_<slot>  Live-Daten, schreibt nur die Bridge
//   log_<slot>       Begegnungen und K.o. laut Bridge (siehe tracker-core.js)
// Die PID ist die Wahrheit: an ihr haengen Fang, Tod und Spitzname.

const SLOTS = SITE.players.map(p => p.slot);

function emptyEncounter(route) { return { route, status: 'uncaught', note: '' }; }

function normalizeSite(d) {
  d.links = dbList(d.links).map(cleanIds);
  d.links.forEach(l => { l.dead = Object.assign({}, l.dead); });
  return d;
}

// ══ SPIELERNAMEN ══
// Reihenfolge: Ordner des Runs, dann global, dann alter Wert im Run, dann Standard.
function getPlayers() {
  const folder = _folders[currentFolderId()] || {};
  const sources = [folder.players, _globalMap.players, data && data.players];
  return SITE.players.map(p => {
    const hit = sources.map(s => s && s[p.slot] && s[p.slot].label).find(Boolean);
    return { ...p, label: hit || p.label };
  });
}

function setFolderPlayer(folderId, slot, value) {
  foldersRef().child(`${folderId}/players/${slot}/label`).set((value || '').trim() || null).catch(writeFailed);
}

// Liegt der Run in einem Ordner, gilt der Name fuer den ganzen Ordner, sonst global.
function renamePlayer(slot) {
  const cur = getPlayers().find(p => p.slot === slot);
  const name = prompt('Name für ' + cur.label + ':', cur.label);
  if (!name || !name.trim()) return;
  const folder = currentFolderId();
  if (folder) setFolderPlayer(folder, slot, name);
  else db.ref(`${SITE.paths.global}/players/${slot}/label`).set(name.trim()).catch(writeFailed);
}

function renderHeader() {
  const players = getPlayers();
  document.getElementById('header-players').innerHTML = players.map(p => `
    <div style="text-align:center;">
      <div onclick="renamePlayer('${p.slot}')" title="Klick zum Umbenennen"
        style="font-size:9px;font-family:'Press Start 2P',monospace;color:${p.color};letter-spacing:1px;margin-bottom:4px;cursor:pointer;">${esc(p.label)}</div>
      <div style="display:flex;align-items:center;justify-content:center;gap:5px;" title="Tode, die ${esc(p.label)} ausgelöst hat">
        <span style="font-size:13px;">💀</span>
        <span style="font-family:'Press Start 2P',monospace;font-size:16px;color:${p.color};text-shadow:0 0 10px ${p.color}66;">${data.links.filter(l => l.killer === p.slot).length}</span>
      </div>
    </div>`).join('');
  document.getElementById('encounter-head').innerHTML = `<th>Route / Ort</th>${
    players.map(p => `<th style="color:${p.color};">${esc(p.label)}</th>`).join('')}<th>Status</th><th>Notiz</th>`;
  document.getElementById('run-subtitle').textContent = (_runsMeta[currentRunId] || {}).name
    || 'Pokémon Schwarz 2 · ' + players.map(p => p.label).join(' · ');
  renderPiTabs();
  renderRunBanner();
}

// ══ AUTOMATIK ══ (laeuft nur im aktiven Run, siehe autoEnabled)
function runAutomation() {
  clearRevived();
  SLOTS.forEach(fillStarter);
  bookEncounters({
    taken: (enc, slot) => !!enc[slot + '_id'],
    isDupe,
    book: (upd, enc, c) => {
      const f = { [c.slot + '_id']: c.species, [c.slot + '_name']: pokeName(c.species), [c.slot + '_pid']: c.pid };
      // Doppelkampf im dunklen Gras: faengt man den Partner, korrigiert watchCatch.
      if (c.pid2) f[c.slot + '_pid2'] = c.pid2;
      putEncounter(upd, enc, f);
      if (SLOTS.every(s => enc[s + '_id'])) markRouteDone(upd, enc.route);
    },
    after: watchCatch,
  });
  watchCatch();
  watchDeaths();
  autoTickBadges();
  persistNicknames();
}

// Dupes-Regel: gesperrt ist die ganze Entwicklungsreihe jedes gefangenen Pokemon,
// egal bei wem. "Gefangen" heisst: der Encounter hat bei allen geklappt.
function isDupe(species) {
  const family = evoFamily(species);
  return data.encounters.some(e => e.status === 'caught' && SLOTS.some(s => family.has(Number(e[s + '_id']))));
}

// Starter = das erste Pokemon im Team, solange der Spielstand noch am Anfang ist.
// Die Level-Grenze schuetzt neue Runs: laeuft beim Anlegen noch das alte Spiel,
// wurde frueher dessen Team-Erster als Starter eingetragen.
function fillStarter(slot) {
  const at = liveOf(slot), starter = at && at.team[0];
  const route = data.routes.find(r => r.method === 'Starter');
  const enc = route && data.encounters.find(e => e.route === route.name);
  if (!starter || !starter.pid || !enc || enc[slot + '_id']) return;
  if (monsOf(slot).some(m => m.level > 15)) return;
  const upd = putEncounter({}, enc, {
    [slot + '_id']: starter.species, [slot + '_name']: pokeName(starter.species), [slot + '_pid']: starter.pid,
  });
  if (SLOTS.every(s => enc[s + '_id'])) markRouteDone(upd, enc.route);
  runUpdate(upd);
}

// Gefangen = die PID der Begegnung taucht in Team oder Box auf. Haben alle
// gefangen, entsteht der Soullink.
function watchCatch() {
  const upd = {};
  for (const enc of data.encounters) {
    for (const s of SLOTS) {
      if (!enc[s + '_pid'] || enc[s + '_caught']) continue;
      const mons = monsOf(s);
      if (mons.some(m => m.pid === enc[s + '_pid'])) {
        putEncounter(upd, enc, { [s + '_caught']: true });
      } else {
        const partner = enc[s + '_pid2'] && mons.find(m => m.pid === enc[s + '_pid2']);
        if (partner) putEncounter(upd, enc, {
          [s + '_id']: partner.species, [s + '_name']: pokeName(partner.species), [s + '_pid']: partner.pid, [s + '_caught']: true,
        });
      }
    }
    if (enc.status !== 'caught' && SLOTS.every(s => enc[s + '_caught'])) {
      putEncounter(upd, enc, { status: 'caught' });
      linkFromEncounter(upd, enc);
      markRouteDone(upd, enc.route);
    }
  }
  runUpdate(upd);
}

// Soullink: faellt eines, fallen alle. Wessen Pokemon zuerst K.o. ging, zaehlt.
function watchDeaths() {
  const fainted = Object.fromEntries(SLOTS.map(s => [s, faintedMons(s)])), upd = {};
  for (const link of data.links) {
    if (SLOTS.every(s => link.dead[s])) continue;
    const killer = SLOTS.find(s => link[s + '_pid'] && fainted[s].has(link[s + '_pid']));
    if (killer) killLink(upd, link, killer);
  }
  runUpdate(upd);
}
function killLink(upd, link, killer) {
  for (const s of SLOTS) { link.dead[s] = true; upd[`links/${link._k}/dead/${s}`] = true; }
  if (killer && !link.killer) { link.killer = killer; upd[`links/${link._k}/killer`] = killer; }
  if (link.route) markRouteDone(upd, link.route);
  console.log('[AutoTracker] 💀 Link gefallen:', link.route || '(ohne Route)', killer ? 'durch ' + killer : '');
}

// Spitznamen stehen nur in den Live-Daten. Solange sie dort sind, fest in den
// Link schreiben — sonst zeigt ein alter Run spaeter nur noch den Art-Namen.
function persistNicknames() {
  const upd = {};
  for (const link of data.links) for (const s of SLOTS) {
    const m = link[s + '_pid'] && monsOf(s).find(x => x.pid === link[s + '_pid']);
    if (m && m.nick && link[s + '_nick'] !== m.nick) {
      link[s + '_nick'] = m.nick;
      upd[`links/${link._k}/${s}_nick`] = m.nick;
    }
  }
  runUpdate(upd);
}

// ══ LINKS ══
function startersChosen() { return data.links.length > 0; }

// Neuen Link vormerken. Jeder Link hat einen eigenen Schluessel; frueher war es
// die Position in der Liste, und zwei Spieler konnten sich ueberschreiben.
// Aus Encountern ist er vorhersagbar: zwei Browser, die denselben Link
// gleichzeitig anlegen, schreiben so denselben Eintrag und keinen doppelten.
function putLink(upd, link, key) {
  if (!key || data.links.some(l => l._k === key)) key = db.ref().push().key;
  link.created = Date.now();
  data.links.push(withKey(link, key));
  upd[`links/${key}`] = link;
}

function linkExists(mons) {
  return data.links.some(l => SLOTS.every(s => mons[s].pid && l[s + '_pid']
    ? l[s + '_pid'] === mons[s].pid : Number(l[s + '_id']) === Number(mons[s].id)));
}

function newLink(route, mons) {
  const link = { route, killer: null, dead: {} };
  for (const s of SLOTS) {
    link.dead[s] = false;
    Object.assign(link, { [s + '_id']: mons[s].id, [s + '_name']: mons[s].name, [s + '_nick']: mons[s].nick || '', [s + '_pid']: mons[s].pid || null });
  }
  return link;
}

function linkFromEncounter(upd, enc) {
  if (!SLOTS.every(s => enc[s + '_id'])) return;
  const linked = new Set(data.links.flatMap(l => SLOTS.map(s => l[s + '_pid'])));
  const mons = {};
  for (const s of SLOTS) {
    // Von Hand eingetragen: PID nachschlagen, wenn es genau ein passendes gibt.
    const family = evoFamily(enc[s + '_id']);
    const same = monsOf(s).filter(m => family.has(m.species) && !linked.has(m.pid));
    mons[s] = { id: enc[s + '_id'], name: enc[s + '_name'], pid: enc[s + '_pid'] || (same.length === 1 ? same[0].pid : null) };
  }
  if (!linkExists(mons)) putLink(upd, newLink(enc.route, mons), 'e' + enc._k);
}

function linkByKey(key) { return data.links.find(l => l._k === key); }
function linkText(link) {
  return `${link.route || '(keine Route)'} — ${SLOTS.map(s => link[s + '_name'] || '?').join(' · ')}`;
}

function deleteLink(key) {
  const link = linkByKey(key);
  if (!link || !confirm(`Soullink löschen?\n\n${linkText(link)}`)) return;
  data.links = data.links.filter(l => l !== link);
  runUpdate({ [`links/${key}`]: null });
  render();
}

// Fuer Spieler ohne Tracker: deren Tode erkennt niemand automatisch.
function markLinkDead(key) {
  const link = linkByKey(key);
  if (!link || !confirm(`Link als gefallen markieren?\n\n${linkText(link)}\n\n(Soullink: alle Partner gelten als tot.)`)) return;
  const upd = {};
  killLink(upd, link, null);
  runUpdate(upd);
  render();
}

function reviveLink(key) {
  const link = linkByKey(key);
  if (!link || !confirm(`Link wiederbeleben?\n\n${linkText(link)}\n\n(Entfernt die Tot-Markierung aller Partner — nur bei Fehleingabe.)`)) return;
  const upd = { [`links/${key}/killer`]: null };
  link.killer = null;
  for (const s of SLOTS) {
    link.dead[s] = false;
    upd[`links/${key}/dead/${s}`] = false;
    putRevived(upd, s, link[s + '_pid']);
  }
  runUpdate(upd);
  render();
}

// Wo steckt das Pokemon eines Links gerade? -> { m, source, idx } oder null
function findLive(slot, pid) {
  const at = liveOf(slot);
  if (!at || !pid) return null;
  for (const source of ['team', 'box']) {
    const idx = at[source].findIndex(m => m.pid === pid);
    if (idx !== -1) return { m: at[source][idx], source, idx };
  }
  return null;
}

function showLinkMon(key, slot) {
  const link = linkByKey(key);
  if (!link) return;
  const live = findLive(slot, link[slot + '_pid']);
  if (live) return showLiveDetail(slot, live.source, live.idx);
  showMonDetail({ species: Number(link[slot + '_id']), nick: link[slot + '_nick'] || '' },
    getPlayers().find(p => p.slot === slot).label + ' · ohne Live-Daten');
}

function linkRow(link, nr) {
  const dead = SLOTS.every(s => link.dead[s]), key = jsArg(link._k);
  const button = 'background:transparent;border:1px solid var(--border);height:24px;min-width:24px;border-radius:4px;cursor:pointer;font-size:12px;';
  return `
    <div style="background:var(--surface2);border:1px solid var(--border);border-radius:6px;padding:8px 10px;${dead ? 'opacity:0.55;' : ''}">
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:6px;">
        <div style="font-family:'Press Start 2P',monospace;font-size:9px;color:var(--muted);letter-spacing:1px;flex-shrink:0;">#${nr}${dead ? ' 💀' : ''}</div>
        <div class="cut" style="font-size:11px;color:var(--accent3);flex:1;">${link.route ? '📍 ' + esc(link.route) : ''}</div>
        ${dead ? `<button onclick="reviveLink(${key})" title="Tot-Markierung entfernen (Fehleingabe)" style="${button}color:var(--accent3);">↺</button>`
               : `<button onclick="markLinkDead(${key})" title="Von Hand als gefallen markieren (z.B. Spieler ohne Tracker)" style="${button}">💀</button>`}
        <button onclick="deleteLink(${key})" title="Diesen Soullink löschen" style="${button}color:var(--dead);font-weight:700;">×</button>
      </div>
      <div style="display:flex;flex-direction:column;gap:3px;">${getPlayers().map(p => linkMon(link, p)).join('')}</div>
    </div>`;
}

function linkMon(link, p) {
  const live = (findLive(p.slot, link[p.slot + '_pid']) || {}).m;
  const species = live ? live.species : Number(link[p.slot + '_id']) || 0;
  const hp = hpInfo(live || {}), dead = hp.ko || link.dead[p.slot];
  const nick = (live && live.nick) || link[p.slot + '_nick'];
  const kind = species ? pokeName(species) : link[p.slot + '_name'] || '?';
  return `
    <div class="link-mon" ${species ? `onclick="showLinkMon(${jsArg(link._k)},'${p.slot}')"` : ''}
      title="${esc(p.label)} · ${esc(nick || kind)}${nick ? ' · ' + esc(kind) : ''}${live ? ` · Lv${live.level ?? '?'}` : ' · ohne Live-Daten'}"
      style="--hover:${p.color};${dead ? 'opacity:0.5;' : live ? '' : 'opacity:0.75;'}">
      ${species ? `<img src="${spriteUrl(species)}" alt="" style="width:28px;height:28px;image-rendering:pixelated;${dead ? 'filter:grayscale(1);' : ''}">` : ''}
      <span style="color:${p.color};font-weight:700;${nick ? '' : 'font-style:italic;'}">${esc(nick || kind)}</span>
      ${hp.has ? `<span style="font-family:'Press Start 2P',monospace;font-size:8px;color:${hp.color};">${live.curHP}/${live.maxHP}</span>` : ''}
      ${link.killer === p.slot ? '<span title="Hier ging es zuerst K.o.">💀</span>' : ''}
    </div>`;
}

function renderLinks() {
  const $ = id => document.getElementById(id);
  const players = getPlayers();
  $('live-empty').style.display = players.some(p => liveOf(p.slot)) ? 'none' : 'block';

  rebuild($('links-status'), players.map(p => {
    const at = liveOf(p.slot), mapKey = autoMapKey(at);
    return `
      <div style="background:var(--surface);border:1px solid ${at ? p.color + '55' : 'var(--border)'};border-radius:6px;padding:8px 12px;display:flex;flex-direction:column;gap:5px;${at ? '' : 'opacity:0.5;'}">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <div style="font-family:'Press Start 2P',monospace;font-size:10px;color:${p.color};letter-spacing:1px;">${esc(p.label)}</div>
          <div style="font-size:10px;color:var(--muted);">${at ? ageTag(p.slot) : 'keine Daten'}</div>
        </div>
        ${at ? `<div class="cut" style="font-size:11px;color:var(--muted);">Map: <strong style="color:var(--text);">${mapLabel(at)}</strong></div>` : ''}
        ${mapKey && !getMapMappings()[mapKey] ? mapBanner(p.slot, mapKey) : ''}
      </div>`;
  }).join(''));

  const team = [], box = [], dead = [];
  data.links.forEach((link, i) => {
    const where = SLOTS.map(s => (findLive(s, link[s + '_pid']) || {}).source);
    const list = SLOTS.every(s => link.dead[s]) ? dead : where.every(w => w === 'box') ? box : team;
    list.push(linkRow(link, i + 1));
  });
  const empty = text => `<div style="text-align:center;color:var(--muted);font-size:12px;padding:18px 0;">${text}</div>`;
  rebuild($('links-team-list'), team.join('') || empty('Keine aktiven Links'));
  rebuild($('links-box-list'), box.join('') || empty('Keine Links in Box'));
  rebuild($('graveyard-list'), dead.join('') || empty('Noch keine gefallenen Links.'));
  $('graveyard-count').textContent = dead.length;
  $('graveyard-btn').style.display = dead.length ? '' : 'none';
}
function showGraveyard() { document.getElementById('graveyard-modal').style.display = 'flex'; }
function hideGraveyard() { document.getElementById('graveyard-modal').style.display = 'none'; }

// ══ MANUELLER LINK ══
let _manualPids = {};             // slot -> PID der Auswahl
function openManualLinkModal() {
  _manualPids = {};
  renderManualLink();
  document.getElementById('manual-link-modal').style.display = 'flex';
}
function hideManualLinkModal() { document.getElementById('manual-link-modal').style.display = 'none'; }
function selectManualLink(slot, pid) { _manualPids[slot] = pid; renderManualLink(); }

function renderManualLink() {
  const route = (document.getElementById('manual-link-route') || {}).value || '';
  const ready = SLOTS.every(s => findLive(s, _manualPids[s]));
  document.getElementById('manual-link-body').innerHTML = getPlayers().map(p => {
    const mons = monsOf(p.slot).filter(m => m.pid), sel = (findLive(p.slot, _manualPids[p.slot]) || {}).m;
    return `
      <div style="margin-bottom:14px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;gap:8px;flex-wrap:wrap;">
          <div style="font-family:'Press Start 2P',monospace;font-size:10px;color:${p.color};letter-spacing:1px;">${esc(p.label)}</div>
          <div style="font-size:11px;">${sel ? `Ausgewählt: <strong style="color:${p.color};">${esc(sel.nick || pokeName(sel.species))}</strong> (Lv${sel.level ?? '?'})`
            : `<span style="color:var(--muted);">Klick ein Pokémon (${mons.length} verfügbar)</span>`}</div>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(72px,1fr));gap:5px;max-height:200px;overflow-y:auto;padding:6px;background:var(--surface2);border-radius:6px;border:1px solid var(--border);">
          ${mons.map(m => `
            <div onclick="selectManualLink('${p.slot}',${m.pid})" title="${esc(m.nick || pokeName(m.species))} · Lv${m.level ?? '?'}"
              style="cursor:pointer;background:var(--surface);border:2px solid ${m === sel ? p.color : 'var(--border)'};border-radius:5px;padding:5px;display:flex;flex-direction:column;align-items:center;gap:2px;">
              <img src="${spriteUrl(m.species)}" alt="" style="width:34px;height:34px;image-rendering:pixelated;">
              <div class="cut" style="font-size:9px;font-weight:600;max-width:100%;">${esc(m.nick || pokeName(m.species))}</div>
              <div style="font-size:8px;color:var(--muted);">${m.box ? `B${m.box}-${m.slot ?? '?'}` : 'Team'} · Lv${m.level ?? '?'}</div>
            </div>`).join('') || '<div style="color:var(--muted);font-size:11px;padding:12px;grid-column:1/-1;text-align:center;">Keine Live-Daten — läuft die Bridge?</div>'}
        </div>
      </div>`;
  }).join('') + `
    <div style="border-top:1px solid var(--border);padding-top:12px;margin-top:6px;">
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:12px;flex-wrap:wrap;">
        <label for="manual-link-route" style="font-size:11px;color:var(--muted);min-width:120px;">Route (optional, hakt ab):</label>
        <select id="manual-link-route" style="flex:1;min-width:160px;background:var(--surface2);border:1px solid var(--border);color:var(--text);padding:5px 10px;border-radius:4px;font-family:'Exo 2',sans-serif;font-size:12px;">
          <option value="">– keine –</option>
          ${data.routes.map(r => `<option value="${esc(r.name)}" ${r.name === route ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}
        </select>
      </div>
      <div style="display:flex;justify-content:flex-end;gap:8px;">
        <button onclick="hideManualLinkModal()" style="background:var(--surface2);border:1px solid var(--border);color:var(--muted);padding:7px 14px;border-radius:4px;cursor:pointer;font-size:12px;">Abbrechen</button>
        <button onclick="confirmManualLink()" ${ready ? '' : 'disabled'} class="btn-primary" style="${ready ? '' : 'opacity:0.45;cursor:not-allowed;'}">Link erstellen</button>
      </div>
    </div>`;
}

function confirmManualLink() {
  const mons = {};
  for (const s of SLOTS) {
    const live = findLive(s, _manualPids[s]);
    if (!live) return;
    mons[s] = { id: live.m.species, name: pokeName(live.m.species), nick: live.m.nick, pid: live.m.pid };
  }
  if (linkExists(mons)) return alert('Diese Pokémon sind bereits verknüpft.');
  const route = document.getElementById('manual-link-route').value || null, upd = {};
  putLink(upd, newLink(route, mons));
  if (route) markRouteDone(upd, route);
  runUpdate(upd);
  hideManualLinkModal();
  render();
}

// ══ TEAM ══
function renderTeamTab() {
  const players = getPlayers();
  const fallen = new Set(data.links.filter(l => SLOTS.every(s => l.dead[s])).flatMap(l => SLOTS.map(s => l[s + '_pid'])));
  document.getElementById('team-empty').style.display = players.some(p => liveOf(p.slot)) ? 'none' : 'block';
  rebuild(document.getElementById('team-tab-body'), players.map(p => {
    const at = liveOf(p.slot);
    const cards = source => at[source].map((m, i) =>
      `<div class="mon-click" onclick="showLiveDetail('${p.slot}','${source}',${i})">${liveMonCard(m, fallen.has(m.pid))}</div>`).join('');
    return `
      <div style="background:var(--surface);border:1px solid ${p.color}55;border-radius:8px;padding:14px;">
        <div style="font-family:'Press Start 2P',monospace;font-size:11px;color:${p.color};letter-spacing:1px;margin-bottom:12px;">${esc(p.label)}
          <span style="color:var(--muted);font-size:9px;">· ${at ? ageTag(p.slot) : 'keine Daten'}</span></div>
        <div style="display:flex;flex-direction:column;gap:6px;">
          ${at && at.team.length ? cards('team') : '<div style="color:var(--muted);font-size:12px;padding:10px;">Kein Team.</div>'}
          ${at && at.box.length ? `<div style="font-family:'Press Start 2P',monospace;font-size:8px;color:var(--muted);letter-spacing:1px;margin:6px 0 0;">PC-BOX (${at.box.length})</div>` + cards('box') : ''}
        </div>
      </div>`;
  }).join(''));
}

// ══ ENCOUNTER ══
function renderEncounters() {
  const players = getPlayers();
  rebuild(document.getElementById('encounter-body'), data.encounters.map((enc, i) => `
    <tr>
      <td style="font-weight:600;">${esc(enc.route)}</td>
      ${players.map(p => {
        const id = Number(enc[p.slot + '_id']) || 0;
        return `<td style="min-width:160px;">
          <div style="display:flex;align-items:center;gap:6px;">
            ${id ? `<img src="${spriteUrl(id)}" alt="" style="width:32px;height:32px;image-rendering:pixelated;flex-shrink:0;" loading="lazy">` : '<div style="width:32px;height:32px;flex-shrink:0;"></div>'}
            <input class="poke-search" type="text" placeholder="Pokémon..." value="${esc(enc[p.slot + '_name'])}" autocomplete="off" style="color:${p.color};"
              onfocus="pokeDrop(this, id => pickEncounter(this, ${i}, '${p.slot}', id))" oninput="this.onfocus()"
              onkeydown="if(event.key==='Enter')this.blur()" onblur="closePokeDrop()" onchange="typeEncounter(${i}, '${p.slot}', this.value)">
            ${enc[p.slot + '_caught'] ? '<span title="Gefangen" style="font-size:11px;">✓</span>' : ''}
          </div>
        </td>`;
      }).join('')}
      <td>
        <select onchange="setEncounterStatus(${i}, this.value);this.blur()">
          <option value="caught" ${enc.status === 'caught' ? 'selected' : ''}>Gefangen</option>
          <option value="uncaught" ${enc.status === 'caught' ? '' : 'selected'}>Nicht gefangen</option>
        </select>
      </td>
      <td><input type="text" value="${esc(enc.note)}" placeholder="Notiz..." oninput="noteEncounter(${i}, this.value)" style="background:transparent;border:none;"></td>
    </tr>`).join(''));
}

// Von Hand eintragen oder korrigieren. Was der Tracker sich zur alten
// Begegnung gemerkt hat, gehoert nicht mehr dazu und muss weg — sonst sprang
// der Eintrag beim naechsten Fang wieder zurueck.
function setEncounterMon(i, slot, id, name) {
  const enc = data.encounters[i];
  const upd = putEncounter({}, enc, {
    [slot + '_id']: id || '', [slot + '_name']: name, [slot + '_pid']: null, [slot + '_pid2']: null, [slot + '_caught']: null,
  });
  if (SLOTS.every(s => enc[s + '_id'])) markRouteDone(upd, enc.route);
  runUpdate(upd);
  render();
}
function pickEncounter(input, i, slot, id) {
  if (!id) return;
  input.value = pokeName(id);
  if (Number(data.encounters[i][slot + '_id']) !== id) setEncounterMon(i, slot, id, pokeName(id));
  input.blur();
}
function typeEncounter(i, slot, text) {
  text = text.trim();
  if (text === (data.encounters[i][slot + '_name'] || '')) return;
  const id = matchPokemon(text);
  setEncounterMon(i, slot, id, id ? pokeName(id) : text);
}
function noteEncounter(i, text) {
  const enc = data.encounters[i];
  enc.note = text;
  writeSoon(`encounters/${enc._k}/note`, text, { [`encounters/${enc._k}/route`]: enc.route });
}
function setEncounterStatus(i, status) {
  const enc = data.encounters[i], fields = { status };
  // "Nicht gefangen" muss halten: ohne PIDs setzt der Tracker es nicht zurueck.
  if (status !== 'caught') for (const s of SLOTS) fields[s + '_pid'] = fields[s + '_pid2'] = fields[s + '_caught'] = null;
  const upd = putEncounter({}, enc, fields);
  if (status === 'caught') linkFromEncounter(upd, enc);
  runUpdate(upd);
  render();
}

// Sucht die ganze Entwicklungsreihe in den Encountern und hebt Treffer hervor.
function jumpToEncounter(id) {
  if (!id) return;
  document.getElementById('enc-search').value = pokeName(id);
  const family = evoFamily(id);
  highlightEncounters(data.encounters.map(e => SLOTS.some(s => family.has(Number(e[s + '_id'])))), pokeName(id));
}

// ══ ANZEIGE ══
function renderSite() {
  renderHeader();
  renderEncounters();
  renderRoutes();
  renderGyms();
  renderLinks();
  renderTeamTab();
  refreshPiEnemy();
  renderStarters();
}

startWhenUnlocked(startTracker);
