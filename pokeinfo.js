// Alles rund um Pokemon-Daten: Nachschlagen, Suchliste, Pokemon-Tab, Detailfenster.
// Gemeinsam fuer Trio, Duo und Solo. Die Daten (Gen-5-Stand) liegen in
// pokedata.js — zur Laufzeit wird nichts mehr von der PokeAPI geholt.

const TYPE_COLORS = {
  normal:'#9e9e9e', fire:'#ff7043', water:'#42a5f5', electric:'#ffd54f', grass:'#66bb6a',
  ice:'#80deea', fighting:'#ef5350', poison:'#ab47bc', ground:'#bcaaa4', flying:'#90caf9',
  psychic:'#f48fb1', bug:'#aed581', rock:'#bfa87a', ghost:'#7e57c2', dragon:'#5c6bc0',
  dark:'#6d4c41', steel:'#90a4ae'
};
const TYPE_DE = {
  normal:'Normal', fire:'Feuer', water:'Wasser', electric:'Elektro', grass:'Pflanze',
  ice:'Eis', fighting:'Kampf', poison:'Gift', ground:'Boden', flying:'Flug',
  psychic:'Psycho', bug:'Käfer', rock:'Gestein', ghost:'Geist', dragon:'Drache',
  dark:'Unlicht', steel:'Stahl'
};
const STATS = [
  ['KP', '#ef5350'], ['Angriff', '#ff7043'], ['Verteidigung', '#ffd54f'],
  ['Sp. Angriff', '#42a5f5'], ['Sp. Vert.', '#66bb6a'], ['Initiative', '#ab47bc'],
];

// ══ NACHSCHLAGEN ══
function pokeName(id)    { return POKEDATA.names[id] || '#' + id; }
function moveName(id)    { return (POKEDATA.moves[id] || ['#' + id])[0]; }
function abilityName(id) { return POKEDATA.abilities[id] || '#' + id; }
function itemName(id)    { return id > 0 ? POKEDATA.items[id] || '#' + id : '–'; }
function monTypes(id)    { return ((POKEDATA.mon[id] || [])[0] || []).map(i => POKEDATA.types[i]); }
function spriteUrl(id)   { return `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/${Number(id) || 0}.png`; }
function wikiUrl(name)   { return 'https://www.pokewiki.de/' + encodeURIComponent(name); }

let _familyOf = null;
function evoFamily(id) {
  if (!_familyOf) {
    _familyOf = {};
    POKEDATA.families.forEach(f => { const s = new Set(f); f.forEach(i => { _familyOf[i] = s; }); });
  }
  return _familyOf[id] || new Set([Number(id)]);
}

let _nameToId = null;
function germanNameToId() {
  if (!_nameToId) {
    _nameToId = {};
    for (const id in POKEDATA.names) _nameToId[POKEDATA.names[id]] = Number(id);
  }
  return _nameToId;
}

// Wie stark trifft jeder Angriffstyp dieses Pokemon? { 4: [...], 2: [...], ... }
function effectiveness(defTypes) {
  const out = { 4: [], 2: [], 0.5: [], 0.25: [], 0: [] };
  POKEDATA.types.forEach((atk, a) => {
    const mult = defTypes.reduce((m, t) => m * POKEDATA.chart[a][POKEDATA.types.indexOf(t)] / 100, 1);
    if (out[mult]) out[mult].push(atk);
  });
  return out;
}

function typeBadges(types, small) {
  return types.map(t => `<span class="type-badge" style="background:${TYPE_COLORS[t]};color:#fff;${small ? 'font-size:9px;padding:1px 6px;' : ''}">${TYPE_DE[t]}</span>`).join('');
}

function wikiLink(name, style) {
  return `<a href="${wikiUrl(name)}" target="_blank" rel="noopener" style="color:var(--accent);text-decoration:none;border-bottom:1px dashed var(--accent);${style || ''}">${esc(name)}</a>`;
}

// ══ SUCHLISTE ══
// Eine gemeinsame Auswahlliste fuer alle Pokemon-Felder. `pick(id)` wird beim
// Anklicken aufgerufen.
let _dropPick = null;
function searchPokemon(query) {
  const q = query.trim().toLowerCase();
  return Object.entries(POKEDATA.names)
    .filter(([id, n]) => !q || n.toLowerCase().includes(q) || id.startsWith(q))
    .slice(0, 40).map(([id, name]) => ({ id: Number(id), name }));
}
function pokeDrop(input, pick) {
  _dropPick = pick;
  const list = document.getElementById('poke-drop');
  const r = input.getBoundingClientRect();
  list.style.top = r.bottom + 'px';
  list.style.left = r.left + 'px';
  list.style.width = r.width + 'px';
  // mousedown statt click: das Feld soll den Fokus erst nach der Auswahl verlieren
  list.innerHTML = searchPokemon(input.value).map(p => `
    <div class="poke-option" onmousedown="event.preventDefault();pickPokemon(${p.id})">
      <img src="${spriteUrl(p.id)}" alt="" loading="lazy">
      <span class="poke-num">#${String(p.id).padStart(3, '0')}</span>
      <span>${esc(p.name)}</span>
    </div>`).join('');
  list.classList.add('open');
}
function pickPokemon(id) {
  const pick = _dropPick;
  closePokeDrop();
  if (pick) pick(id);
}
function closePokeDrop() {
  document.getElementById('poke-drop').classList.remove('open');
}

// Freitext aus einem Feld einem Pokemon zuordnen: genau, dann Anfang, dann Teil.
function matchPokemon(text) {
  const q = text.trim().toLowerCase();
  if (!q) return null;
  const all = Object.entries(POKEDATA.names);
  const hit = all.find(([, n]) => n.toLowerCase() === q) || all.find(([, n]) => n.toLowerCase().startsWith(q))
           || all.find(([, n]) => n.toLowerCase().includes(q));
  return hit ? Number(hit[0]) : null;
}

// ══ POKEMON-TAB ══
let piMode = 'search';            // 'search' oder der Slot des Spielers, dessen Gegner gezeigt wird
let _piMoves = [];
let _piShown = null;              // Schluessel des angezeigten Gegners
const _piEnemy = {};              // slot -> { team, idx, active, revealed }

function showStats(stats, el, bstEl) {
  el.innerHTML = stats.map((v, i) => `
    <div style="display:flex;flex-direction:column;gap:2px;">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <span style="font-size:10px;color:var(--muted);font-weight:600;">${STATS[i][0]}</span>
        <span style="font-family:'Press Start 2P',monospace;font-size:9px;color:var(--text);">${v}</span>
      </div>
      <div style="background:rgba(0,0,0,0.35);border-radius:3px;height:6px;overflow:hidden;">
        <div style="width:${Math.min(100, Math.round(v / 255 * 100))}%;height:100%;background:${STATS[i][1]};border-radius:3px;"></div>
      </div>
    </div>`).join('');
  bstEl.textContent = stats.reduce((a, b) => a + b, 0);
}

// Zeigt eine Art. formId: Nummer der Form, sonst die Standardform.
function selectPokeInfo(id, formId) {
  const mon = POKEDATA.mon[formId] || POKEDATA.mon[id];
  if (!mon) return;
  const $ = x => document.getElementById(x);
  const name = pokeName(id);
  if (piMode === 'search') $('pokeinfo-search').value = name;

  const sprite = $('pokeinfo-sprite');
  sprite.src = spriteUrl(formId || id);
  sprite.style.display = 'block';
  $('pokeinfo-wikilink').href = wikiUrl(name);
  $('pokeinfo-wikilink').textContent = name;

  const forms = POKEDATA.forms[id] || [];
  $('pokeinfo-forms-wrap').style.display = forms.length ? 'block' : 'none';
  $('pokeinfo-forms').innerHTML = !forms.length ? '' : [[id, 'Standardform'], ...forms]
    .map(([f, label]) => `<option value="${f}" ${f === (formId || id) ? 'selected' : ''}>${esc(label)}</option>`).join('');
  $('pokeinfo-forms').onchange = e => selectPokeInfo(id, Number(e.target.value));

  const types = monTypes(formId || id);
  $('pokeinfo-types').innerHTML = typeBadges(types);
  const eff = effectiveness(types);
  for (const [box, mult] of [['eff-4x', 4], ['eff-2x', 2], ['eff-half', 0.5], ['eff-quarter', 0.25], ['eff-immune', 0]]) {
    $(box).innerHTML = eff[mult].length ? `<div class="eff-types">${typeBadges(eff[mult])}</div>`
      : '<span style="color:var(--muted);font-size:12px;">–</span>';
  }

  showStats(mon[1], $('pokeinfo-stats'), $('bst-value'));
  const rate = POKEDATA.catch[id];
  $('catchrate-value').textContent = rate;
  $('catchrate-chance').textContent = `(${catchChance(rate).toFixed(1)}%)`;

  const [a1, a2, hidden] = mon[2];
  $('pokeinfo-abilities').innerHTML = [a1, a2 !== a1 && a2, hidden].map((a, i) => !a ? '' : `
    <div style="display:flex;align-items:center;gap:10px;">
      ${wikiLink(abilityName(a), 'font-size:14px;font-weight:700;')}
      ${i === 2 ? '<span title="Versteckte Fähigkeit" style="font-size:10px;background:rgba(121,134,203,0.2);border:1px solid var(--muted);color:var(--muted);padding:2px 7px;border-radius:3px;font-weight:700;letter-spacing:1px;">VF</span>' : ''}
    </div>`).join('');

  _piMoves = [];
  for (let i = 0; i < mon[3].length; i += 2) {
    const [mName, mType] = POKEDATA.moves[mon[3][i + 1]];
    _piMoves.push({ level: mon[3][i], name: mName, type: POKEDATA.types[mType] });
  }
  updateMoves();
  $('pokeinfo-output').style.display = 'block';
}

// Fangchance in Gen 5: volle KP, Pokeball, kein Status, normales Gras.
function catchChance(rate) {
  const x = rate / 3;
  if (x >= 255) return 100;
  const y = Math.floor(65536 / Math.sqrt(Math.sqrt(255 / x)));
  return Math.min(100, Math.pow(y / 65536, 3) * 100);
}

function syncLevelInput(source) {
  const slider = document.getElementById('level-slider'), input = document.getElementById('level-input');
  if (source === 'slider') input.value = slider.value;
  else slider.value = Math.min(100, Math.max(1, parseInt(input.value) || 1));
  updateMoves();
}

function updateMoves() {
  const level = parseInt(document.getElementById('level-slider').value);
  const el = document.getElementById('pokeinfo-moves');
  if (!_piMoves.length) return;
  const available = _piMoves.filter(m => m.level <= level);
  if (!available.length) {
    el.innerHTML = '<div style="color:var(--muted);font-size:13px;">Keine Attacken bei diesem Level.</div>';
    return;
  }
  const { heldSet, uncertainLevels } = simulateMoveset(available, level);
  const hint = uncertainLevels.size ? `
    <div style="display:flex;gap:8px;align-items:flex-start;background:rgba(255,213,79,0.08);border:1px solid rgba(255,213,79,0.45);border-radius:6px;padding:8px 10px;margin-bottom:8px;font-size:12px;">
      <span>⚠️</span>
      <span>Auf ${[...uncertainLevels].sort((a, b) => a - b).map(l => 'Lv. ' + l).join(' und ')}
      liegen mehr Attacken, als in die vier Plätze passen. Welche davon das Pokémon behält, hängt von der
      Lernreihenfolge ab und lässt sich hier nicht sicher sagen — sie sind unten gelb markiert.
      <strong>Die tatsächlichen Attacken stehen im Gegner-Tab</strong>, sobald das Pokémon im Spiel sichtbar ist.</span>
    </div>` : '';
  // neueste oben; drei Zustaende: sicher dabei, unsicher, sicher verdraengt
  el.innerHTML = hint + [...available].reverse().map(m => {
    const unsure = uncertainLevels.has(m.level), held = heldSet.has(m.name), gone = !unsure && !held;
    return `
    <div title="${unsure ? 'Reihenfolge auf diesem Level nicht gesichert' : held ? 'Hat das Pokémon auf diesem Level' : 'Bereits verdrängt'}"
      style="display:flex;align-items:center;gap:10px;padding:6px 10px;background:var(--surface2);border-radius:6px;${unsure ? 'border:1px dashed rgba(255,213,79,0.7);' : ''}${gone ? 'opacity:0.7;' : ''}">
      <span style="font-family:'Press Start 2P',monospace;font-size:9px;color:${unsure ? 'var(--gold)' : held ? 'var(--muted)' : 'var(--dead)'};min-width:36px;">Lv.${m.level}</span>
      <span style="font-weight:700;font-size:14px;color:${gone ? 'var(--dead)' : 'var(--text)'};">${esc(m.name)}</span>
      <span class="type-badge" style="background:${TYPE_COLORS[m.type]};color:#fff;font-size:11px;${gone ? 'filter:grayscale(0.5);' : ''}">${TYPE_DE[m.type]}</span>
      ${unsure ? '<span style="margin-left:auto;font-size:11px;color:var(--gold);">?</span>' : ''}
    </div>`;
  }).join('');
}

// Umschalter "Suche / Gegner je Spieler"
function renderPiTabs() {
  document.getElementById('pi-subtabs').innerHTML = [{ slot: 'search', label: '🔍 Suche' },
    ...getPlayers().map(p => ({ slot: p.slot, label: '⚔ ' + (SITE.players.length > 1 ? p.label : 'Gegner') }))]
    .map(t => `<button class="pi-subtab ${t.slot === piMode ? 'active' : ''}" onclick="showPiMode('${t.slot}')">${esc(t.label)}</button>`).join('');
}

function showPiMode(mode) {
  piMode = mode;
  _piShown = null;
  const show = (id, on) => { document.getElementById(id).style.display = on ? '' : 'none'; };
  const search = mode === 'search';
  show('pi-search-wrap', search);
  show('pi-learnset-box', search);
  show('pi-actual-moves-box', !search);
  document.getElementById('pi-enemy-slots').style.display = 'none';
  document.getElementById('pi-enemy-empty').style.display = 'none';
  renderPiTabs();
  if (!search) return refreshPiEnemy();
  const id = matchPokemon(document.getElementById('pokeinfo-search').value);
  if (id) selectPokeInfo(id);
  else { show('pokeinfo-output', false); show('pokeinfo-sprite', false); }
}

function setPiEnemyIdx(slot, idx) {
  const st = _piEnemy[slot];
  if (!st) return;
  st.revealed.add(idx);           // Klick deckt diesen Slot auf
  st.idx = idx;
  refreshPiEnemy();
}

// Gegner-Ansicht. Folgt dem Pokemon, das gerade vorne steht; ein Klick auf
// einen anderen Slot gilt bis zum naechsten Wechsel. Noch nicht gesehene
// Pokemon eines Trainers bleiben verdeckt (kein Spoiler).
function refreshPiEnemy() {
  if (piMode === 'search') return;
  const $ = x => document.getElementById(x);
  const player = getPlayers().find(p => p.slot === piMode);
  const at = liveOf(piMode);
  const team = !at ? [] : at.enemyTeam.length ? at.enemyTeam : at.enemy ? [at.enemy] : [];

  const key = team.map(m => m.pid).join(',');
  let st = _piEnemy[piMode];
  if (!st || st.team !== key) st = _piEnemy[piMode] = { team: key, idx: 0, active: -1, revealed: new Set([0]) };
  const active = at && at.enemy ? team.findIndex(m => m.pid === at.enemy.pid) : -1;
  if (active >= 0 && active !== st.active) { st.active = st.idx = active; st.revealed.add(active); }

  $('pi-enemy-slots').style.display = team.length > 1 ? 'flex' : 'none';
  $('pi-enemy-slots').innerHTML = team.length < 2 ? '' : team.map((m, i) => {
    const on = i === st.idx, seen = st.revealed.has(i);
    return `<button onclick="setPiEnemyIdx('${piMode}',${i})" title="${seen ? esc(pokeName(m.species)) + ` (Lv${m.level ?? '?'})` : 'Noch nicht gesehen — klicken zum Aufdecken'}"
      style="background:${on ? player.color : 'var(--surface)'};border:1px solid ${on ? player.color : 'var(--border)'};color:${on ? 'var(--bg)' : 'var(--text)'};padding:4px 8px;border-radius:4px;cursor:pointer;opacity:${seen ? 1 : 0.75};font-size:11px;font-weight:${on ? 700 : 500};display:flex;align-items:center;gap:4px;">
      ${seen ? `<img src="${spriteUrl(m.species)}" alt="" style="width:20px;height:20px;image-rendering:pixelated;">`
             : '<span style="display:inline-flex;width:20px;height:20px;align-items:center;justify-content:center;background:var(--surface2);border:1px solid var(--border);border-radius:3px;font-weight:700;font-size:13px;color:var(--muted);">?</span>'}${i + 1}
    </button>`;
  }).join('');

  const en = team[st.idx];
  $('pi-enemy-empty').style.display = en ? 'none' : 'block';
  $('pi-enemy-player-label').textContent = SITE.players.length > 1 ? 'bei ' + player.label : '';
  if (!en) {
    $('pokeinfo-output').style.display = 'none';
    $('pokeinfo-sprite').style.display = 'none';
    _piShown = null;
    return;
  }
  const shown = [piMode, st.idx, en.species, en.ability, ...(en.moves || [])].join('|');
  if (_piShown === shown) return;           // gleicher Gegner: nichts neu bauen
  _piShown = shown;
  selectPokeInfo(en.species);
  $('pi-actual-moves-box').style.display = '';

  const box = name => `<a href="${wikiUrl(name)}" target="_blank" rel="noopener" class="wiki-box">${esc(name)} <span style="font-size:10px;color:var(--muted);">↗</span></a>`;
  if (en.ability) $('pokeinfo-abilities').innerHTML = box(abilityName(en.ability));   // nur die, die es wirklich hat
  const moves = (en.moves || []).filter(m => m > 0);
  $('pi-actual-moves-list').innerHTML = moves.length ? moves.map(m => box(moveName(m))).join('')
    : '<div style="color:var(--muted);font-size:13px;">Keine Attacken bekannt.</div>';
}

function renderStarters() {
  // Nach der Wahl (erster Link bzw. Starter eingetragen) hat der Kasten ausgedient.
  const sets = startersChosen() ? [] : getPlayers().map(p => ({
    label: SITE.players.length > 1 ? p.label : '',
    names: Object.values(data[SITE.key === 'solo' ? 'starters' : 'starters_' + p.slot] || {}),
  }));
  renderStarterBox('pi-starters-box', sets, germanNameToId(), spriteUrl, 'selectStarter');
}
function selectStarter(id) {
  if (piMode !== 'search') showPiMode('search');
  selectPokeInfo(id);
}

// ══ KARTE + DETAILFENSTER FUER EIN GEFANGENES POKEMON ══
function hpInfo(m) {
  const has = typeof m.curHP === 'number' && m.maxHP > 0;
  const ratio = has ? Math.max(0, Math.min(1, m.curHP / m.maxHP)) : 1;
  return { has, ratio, ko: has && m.curHP === 0, color: ratio > 0.5 ? '#a5d6a7' : ratio > 0.2 ? '#ffd54f' : '#ef5350' };
}

function liveMonCard(m, isMarkedDead) {
  const name = pokeName(m.species), hp = hpInfo(m), dead = hp.ko || isMarkedDead;
  return `
    <div style="display:flex;gap:8px;align-items:center;background:var(--surface2);border:1px solid var(--border);border-radius:6px;padding:6px 8px;${dead ? 'opacity:0.5;' : ''}">
      <img src="${spriteUrl(m.species)}" alt="" style="width:42px;height:42px;image-rendering:pixelated;flex-shrink:0;${dead ? 'filter:grayscale(1);' : ''}">
      <div style="flex:1;min-width:0;">
        <div style="display:flex;justify-content:space-between;gap:6px;align-items:baseline;">
          <div class="cut" style="font-weight:700;font-size:12px;${m.nick ? '' : 'font-style:italic;color:var(--muted);'}" title="${esc(m.nick || name)} · ${esc(name)}">${esc(m.nick || name)}</div>
          <div style="font-family:'Press Start 2P',monospace;font-size:9px;color:var(--gold);flex-shrink:0;">Lv${m.level ?? '?'}</div>
        </div>
        <div class="cut" style="font-size:10px;color:var(--muted);">${esc(name)}</div>
        ${hp.has ? `
          <div style="display:flex;align-items:center;gap:5px;margin-top:3px;">
            <div style="flex:1;height:5px;background:rgba(0,0,0,0.35);border-radius:3px;overflow:hidden;">
              <div style="width:${hp.ratio * 100}%;height:100%;background:${hp.color};"></div>
            </div>
            <div style="font-family:'Press Start 2P',monospace;font-size:8px;color:${hp.color};flex-shrink:0;">${m.curHP}/${m.maxHP}</div>
          </div>` : ''}
      </div>
    </div>`;
}

// Detail zu einem Pokemon aus Team/Box eines Spielers
function showLiveDetail(slot, source, idx) {
  const at = liveOf(slot), m = at && at[source][idx];
  if (!m) return;
  const where = source === 'team' ? `Team Slot ${idx + 1}` : `PC-Box ${m.box ?? '?'}-${m.slot ?? idx + 1}`;
  const player = getPlayers().find(p => p.slot === slot);
  showMonDetail(m, SITE.players.length > 1 ? `${player.label} · ${where}` : where);
}

function hideMonDetail() {
  document.getElementById('mon-detail-modal').style.display = 'none';
}
function showMonDetail(m, title) {
  const name = pokeName(m.species), hp = hpInfo(m), mon = POKEDATA.mon[m.species];
  const types = monTypes(m.species), eff = effectiveness(types);
  const moves = (m.moves || []).filter(x => x > 0);
  const row = (label, list, color) => !list.length ? '' : `
    <div style="display:flex;align-items:center;gap:8px;">
      <span style="min-width:34px;color:${color};font-family:'Press Start 2P',monospace;font-size:9px;">${label}</span>
      <div style="display:flex;flex-wrap:wrap;gap:3px;">${typeBadges(list, true)}</div>
    </div>`;
  const head = 'color:var(--muted);font-size:10px;letter-spacing:1px;';
  document.getElementById('mon-detail-title').textContent = title;
  document.getElementById('mon-detail-body').innerHTML = `
    <div style="display:flex;gap:14px;align-items:flex-start;margin-bottom:16px;">
      <img src="${spriteUrl(m.species)}" alt="" style="width:96px;height:96px;image-rendering:pixelated;flex-shrink:0;${hp.ko ? 'filter:grayscale(1);opacity:0.6;' : ''}">
      <div style="flex:1;min-width:0;">
        <div style="font-weight:700;font-size:18px;">${m.nick ? esc(m.nick) : wikiLink(name)}</div>
        <div style="font-size:13px;color:var(--muted);">${wikiLink(name)} · #${String(m.species).padStart(3, '0')}</div>
        ${m.level ? `<div style="font-family:'Press Start 2P',monospace;font-size:12px;color:var(--gold);margin-top:6px;">Lv ${m.level}</div>` : ''}
        ${hp.has ? `
          <div style="margin-top:8px;">
            <div style="font-size:12px;color:${hp.color};font-weight:600;">${m.curHP}/${m.maxHP} KP${hp.ko ? ' 💀' : ''}</div>
            <div style="width:100%;max-width:240px;height:6px;background:var(--surface2);border-radius:3px;overflow:hidden;margin-top:3px;">
              <div style="width:${hp.ratio * 100}%;height:100%;background:${hp.color};"></div>
            </div>
          </div>` : ''}
        <div style="display:flex;gap:5px;margin-top:8px;flex-wrap:wrap;">${typeBadges(types, true)}</div>
      </div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:12px;font-size:12px;">
      <div class="detail-box"><div style="${head}">ITEM</div>${m.item ? wikiLink(itemName(m.item)) : '–'}</div>
      <div class="detail-box"><div style="${head}">FÄHIGKEIT</div>${m.ability ? wikiLink(abilityName(m.ability)) : '–'}</div>
    </div>
    ${mon ? `
    <div class="detail-box">
      <div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:8px;">
        <div style="${head}">BASISWERTE</div>
        <div style="font-family:'Press Start 2P',monospace;font-size:11px;color:var(--gold);">BST: <span id="mon-detail-bst"></span></div>
      </div>
      <div id="mon-detail-stats" style="display:flex;flex-direction:column;gap:5px;"></div>
    </div>
    <div class="detail-box">
      <div style="${head}margin-bottom:6px;">SCHWÄCHEN / RESISTENZEN</div>
      <div style="display:flex;flex-direction:column;gap:4px;">
        ${row('4×', eff[4], '#ef5350')}${row('2×', eff[2], '#ff7043')}${row('½×', eff[0.5], '#66bb6a')}${row('¼×', eff[0.25], '#26a69a')}${row('0×', eff[0], '#7986cb')}
      </div>
    </div>` : ''}
    <div class="detail-box">
      <div style="${head}margin-bottom:6px;">⚔ ATTACKEN</div>
      ${moves.length ? moves.map(x => `<a href="${wikiUrl(moveName(x))}" target="_blank" rel="noopener" class="wiki-box">${esc(moveName(x))}</a>`).join('')
                     : '<div style="color:var(--muted);font-size:12px;">Keine Daten</div>'}
    </div>`;
  if (mon) showStats(mon[1], document.getElementById('mon-detail-stats'), document.getElementById('mon-detail-bst'));
  document.getElementById('mon-detail-modal').style.display = 'flex';
}
