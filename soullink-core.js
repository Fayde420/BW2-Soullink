// Kern der Soullink-Seiten (Trio, Duo, SoulSilver). Was sie unterscheidet — Spieler,
// Farben, Datenbank — steht in site-config.js.
//
// Datenmodell je Run (nach normalizeRun):
//   encounters[]  { route, status, note, <slot>_id/_name/_pid/_pid2/_caught }
//   links[]       { route, killer, created, dead:{slot:bool}, <slot>_id/_name/_nick/_pid }
//   autoTeam_<slot>  Live-Daten, schreibt nur die Bridge
//   log_<slot>       Begegnungen und K.o. laut Bridge (siehe tracker-core.js)
// Die PID ist die Wahrheit: an ihr haengen Fang, Tod und Spitzname.

const SLOTS = SITE.players.map(p => p.slot);

document.body.insertAdjacentHTML('beforeend', modal('graveyard-modal', 'Friedhof', '<div id="graveyard-list" class="stack"></div>', 680)
  + modal('manual-link-modal', 'Manueller Link', `
    <p class="muted" style="margin-bottom:14px;">Wähle pro Spieler ein Pokémon aus Team oder Box und, wenn du magst, eine Route.</p>
    <div id="manual-link-body"></div>`, 760));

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
    <button class="death" onclick="renamePlayer('${p.slot}')" style="--c:${p.color};"
      title="Tode, die ${esc(p.label)} ausgelöst hat${SITE.rounds ? '' : ' · Klick zum Umbenennen'}"><span class="cut">${esc(p.label)}</span>${icon('skull')} ${data.links.filter(l => l.killer === p.slot).length}</button>`).join('');
  document.getElementById('encounter-head').innerHTML = `<th>Route / Ort</th>${
    players.map(p => `<th style="color:${p.color};">${esc(p.label)}</th>`).join('')}<th>Status</th><th>Notiz</th>`;
  document.getElementById('run-subtitle').textContent = (_runsMeta[currentRunId] || {}).name
    || GAME.name + ' · ' + players.map(p => p.label).join(' · ');
  renderPiTabs();
  renderRunBanner();
}

// ══ AUTOMATIK ══ (laeuft nur im aktiven Run, siehe autoEnabled)
function runAutomation() {
  clearRevived();
  skipEarlyDeaths();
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
  if (SITE.rounds) writeRanking();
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
function starterChosen(slot) { return data.links.some(l => l[slot + '_id']); }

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
  return `${link.route ? routeLabel(link.route) : '(keine Route)'} — ${SLOTS.map(s => link[s + '_name'] || '?').join(' · ')}`;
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
  return `
    <div class="link ${dead ? 'dead' : ''}">
      <div class="link-top">
        <span class="cut"><span class="muted">${nr}.</span> ${esc(link.route ? routeLabel(link.route) : 'Ohne Route')}</span>
        ${dead ? `<button class="btn icon" onclick="reviveLink(${key})" title="Tot-Markierung entfernen (Fehleingabe)">${icon('undo')}</button>`
               : `<button class="btn icon" onclick="markLinkDead(${key})" title="Von Hand als gefallen markieren (z.B. Spieler ohne Tracker)">${icon('skull')}</button>`}
        <button class="btn icon red" onclick="deleteLink(${key})" title="Diesen Soullink löschen">${icon('trash')}</button>
      </div>
      <div class="link-mons" style="--n:${SLOTS.length};">${getPlayers().map(p => linkMon(link, p)).join('')}</div>
    </div>`;
}

function linkMon(link, p) {
  const live = (findLive(p.slot, link[p.slot + '_pid']) || {}).m;
  const species = live ? live.species : Number(link[p.slot + '_id']) || 0;
  const dead = hpInfo(live || {}).ko || link.dead[p.slot];
  const nick = (live && live.nick) || link[p.slot + '_nick'];
  const kind = species ? pokeName(species) : link[p.slot + '_name'] || '?';
  return `
    <div class="link-mon ${dead ? 'dead' : ''}" ${species ? `onclick="showLinkMon(${jsArg(link._k)},'${p.slot}')"` : ''}
      title="${esc(p.label)} · ${esc(nick || kind)}${nick ? ' · ' + esc(kind) : ''}${live ? ` · Lv. ${live.level ?? '?'}` : ' · ohne Live-Daten'}" style="--c:${p.color};">
      ${species ? `<img class="sprite xs" src="${spriteUrl(species)}" alt="">` : ''}
      <div><b class="cut">${esc(nick || kind)}${link.killer === p.slot ? ` <span title="Hier ging es zuerst K.o.">${icon('skull')}</span>` : ''}</b>${live ? hpBar(live) : ''}</div>
    </div>`;
}

function renderLinks() {
  const $ = id => document.getElementById(id);
  const players = getPlayers();
  $('live-empty').style.display = players.some(p => liveOf(p.slot)) ? 'none' : 'block';

  rebuild($('links-status'), players.map(p => {
    const at = liveOf(p.slot);
    return `
      <div class="panel player" style="--c:${p.color};">
        <div class="head"><span class="cut" style="color:${p.color};">${esc(p.label)}</span><span class="end">${at ? ageTag(p.slot) : 'keine Daten'}</span></div>
        ${at ? `<div class="cut muted">Ort: ${mapLabel(at)}</div>` : ''}
      </div>`;
  }).join(''));

  const team = [], box = [], dead = [];
  data.links.forEach((link, i) => {
    const where = SLOTS.map(s => (findLive(s, link[s + '_pid']) || {}).source);
    const list = SLOTS.every(s => link.dead[s]) ? dead : where.every(w => w === 'box') ? box : team;
    list.push(linkRow(link, i + 1));
  });
  const empty = text => `<div class="empty">${text}</div>`;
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
      <div style="margin-bottom:14px;--c:${p.color};">
        <div class="head" style="margin-bottom:6px;color:${p.color};">${esc(p.label)}
          <span class="end">${sel ? `Ausgewählt: ${esc(sel.nick || pokeName(sel.species))}` : `${mons.length} zur Auswahl`}</span></div>
        <div class="pick-grid">
          ${mons.map(m => `
            <button class="pick ${m === sel ? 'on' : ''}" onclick="selectManualLink('${p.slot}',${m.pid})" title="${esc(m.nick || pokeName(m.species))} · ${m.box ? `Box ${m.box}, Platz ${m.slot ?? '?'}` : 'Team'}">
              <img class="sprite xs" src="${spriteUrl(m.species)}" alt="">
              <span class="cut">${esc(m.nick || pokeName(m.species))}</span>
              <span class="muted" style="font-weight:400;">${m.box ? 'Box · ' : ''}Lv. ${m.level ?? '?'}</span>
            </button>`).join('') || '<div class="empty" style="grid-column:1/-1;">Keine Live-Daten — ist der Tracker-Starter an?</div>'}
        </div>
      </div>`;
  }).join('') + `
    <div class="modal-foot">
      <select id="manual-link-route" class="field" aria-label="Route" style="flex:1;min-width:180px;">
        <option value="">Keine Route</option>
        ${data.routes.map(r => `<option value="${esc(r.name)}" ${r.name === route ? 'selected' : ''}>${esc(routeLabel(r.name))}</option>`).join('')}
      </select>
      <button class="btn" onclick="hideManualLinkModal()">Abbrechen</button>
      <button class="btn-primary" onclick="confirmManualLink()" ${ready ? '' : 'disabled'}>Link erstellen</button>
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
      <div class="panel player" style="--c:${p.color};">
        <div class="head"><span class="cut" style="color:${p.color};">${esc(p.label)}</span><span class="end">${at ? ageTag(p.slot) : 'keine Daten'}</span></div>
        <div class="stack">
          ${at && at.team.length ? cards('team') : '<div class="empty">Kein Team.</div>'}
          ${at && at.box.length ? `<div class="head" style="margin:8px 0 0;">PC-Box <span class="n">${at.box.length}</span></div>` + cards('box') : ''}
        </div>
      </div>`;
  }).join(''));
}

// ══ ENCOUNTER ══
function renderEncounters() {
  const players = getPlayers();
  rebuild(document.getElementById('encounter-body'), data.encounters.map((enc, i) => `
    <tr class="enc ${enc.status === 'caught' ? 'caught' : ''} ${players.some(p => enc[p.slot + '_name']) ? '' : 'none'}">
      <td class="place" onclick="this.parentElement.classList.toggle('open')">${esc(routeLabel(enc.route))}</td>
      ${players.map(p => {
        const id = Number(enc[p.slot + '_id']) || 0;
        return `<td class="player"><div class="enc-mon" style="--c:${p.color};">
            ${id ? `<img class="sprite xs" src="${spriteUrl(id)}" alt="" loading="lazy">` : ''}
            <input type="text" placeholder="${esc(p.label)}…" aria-label="Pokémon von ${esc(p.label)}" value="${esc(enc[p.slot + '_name'])}" autocomplete="off"
              onfocus="pokeDrop(this, id => pickEncounter(this, ${i}, '${p.slot}', id))" oninput="this.onfocus()"
              onkeydown="if(event.key==='Enter')this.blur()" onblur="closePokeDrop()" onchange="typeEncounter(${i}, '${p.slot}', this.value)">
            ${enc[p.slot + '_caught'] ? `<span title="Gefangen">${icon('check')}</span>` : ''}
          </div></td>`;
      }).join('')}
      <td class="state">${statusSelect(i, enc.status)}</td>
      <td><input type="text" value="${esc(enc.note)}" placeholder="Notiz…" aria-label="Notiz" oninput="noteEncounter(${i}, this.value)"></td>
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
  renderItems();
  renderStarters();
  if (SITE.rounds) renderRanking();
}
