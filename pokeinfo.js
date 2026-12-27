// Alles rund um Pokemon-Daten: Nachschlagen, Suchliste, Pokemon-Tab, Detailfenster.
// Gemeinsam fuer Trio, Duo und Solo. Die Daten (Stand des jeweiligen Spiels) liegen in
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
const STAT_SHORT = ['KP', 'Ang', 'Vert', 'SpA', 'SpV', 'Init'];

// ══ NACHSCHLAGEN ══
function pokeName(id)    { return POKEDATA.names[id] || '#' + id; }
function moveName(id)    { return (POKEDATA.moves[id] || ['#' + id])[0]; }
function abilityName(id) { return POKEDATA.abilities[id] || '#' + id; }
function itemName(id)    { return id > 0 ? POKEDATA.items[id] || '#' + id : '–'; }
function monTypes(id)    { return ((POKEDATA.mon[id] || [])[0] || []).map(i => POKEDATA.types[i]); }
// Nummer der Form in POKEDATA.mon und bei den Bildern: Rotom + Form 2 -> Wasch-Rotom.
// Das Spiel zaehlt die Formen einer Art durch, 0 ist die normale.
function formOf(m)       { return ((POKEDATA.forms[m.species] || [])[m.form - 1] || [m.species])[0]; }
function spriteUrl(id)   { return `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/${Number(id) || 0}.png`; }
// Diese drei heissen im Wiki wie in den neueren Spielen
const WIKI_NAME = { 'Fährte': 'Erfassen', Wertehalter: 'Klebekörper', Wetterfest: 'Partikelschutz' };
function wikiUrl(name)   { return 'https://www.pokewiki.de/' + encodeURIComponent(WIKI_NAME[name] || name); }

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

// Faehigkeiten, die einen Typ abfangen oder abschwaechen (Stand Gen 5). Der
// Randomizer mischt sie, und dann trifft "Boden 2x" ein Pokemon mit Schwebe nie.
const ABILITY_VS_TYPE = {
  26: { ground: 0 }, 10: { electric: 0 }, 31: { electric: 0 }, 78: { electric: 0 }, 11: { water: 0 }, 87: { water: 0 },
  114: { water: 0 }, 18: { fire: 0 }, 157: { grass: 0 }, 47: { fire: 0.5, ice: 0.5 }, 85: { fire: 0.5 },
};
// Blitzfaenger und Sturmsog lenken vor Gen 5 nur um, sie schuetzen nicht
if (GAME.gen < 5) { delete ABILITY_VS_TYPE[31]; delete ABILITY_VS_TYPE[114]; }
const WONDER_GUARD = 25;

// Wie stark trifft jeder Angriffstyp dieses Pokemon? { 4: [...], 2: [...], ... }
function effectiveness(defTypes, ability) {
  const out = { 4: [], 2: [], 0.5: [], 0.25: [], 0: [] };
  POKEDATA.types.forEach((atk, a) => {
    let mult = defTypes.reduce((m, t) => m * POKEDATA.chart[a][POKEDATA.types.indexOf(t)] / 100, 1);
    mult *= (ABILITY_VS_TYPE[ability] || {})[atk] ?? 1;
    if (ability === WONDER_GUARD && mult < 2) mult = 0;
    if (mult > 0 && mult < 0.25) mult = 0.25;
    if (out[mult]) out[mult].push(atk);
  });
  return out;
}
function abilityMatters(ability) { return ability in ABILITY_VS_TYPE || ability === WONDER_GUARD; }

// Dunkle Schrift auf hellen Typfarben (Elektro, Eis ...), sonst weisse
const TYPE_TEXT = Object.fromEntries(Object.entries(TYPE_COLORS).map(([t, hex]) => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  return [t, r * 0.299 + g * 0.587 + b * 0.114 > 140 ? '#10131d' : '#fff'];
}));
function typeBadges(types, small) {
  return types.map(t => `<span class="type-badge ${small ? 'small' : ''}" style="background:${TYPE_COLORS[t]};color:${TYPE_TEXT[t]};">${TYPE_DE[t]}</span>`).join('');
}

function wikiLink(name) { return `<a href="${wikiUrl(name)}" target="_blank" rel="noopener" title="Im PokéWiki öffnen">${esc(name)}</a>`; }
function wikiBox(name, extra = '') { return `<a class="wiki-box" href="${wikiUrl(name)}" target="_blank" rel="noopener" title="Im PokéWiki öffnen">${esc(name)}${extra}</a>`; }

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
const _piEnemy = {};              // slot -> { pids, seen, field, shown }, siehe trackEnemy

function statRows(stats) {
  return stats.map((v, i) => `
    <div class="stat"><span class="muted">${STATS[i][0]}</span><i style="--w:${Math.min(100, Math.round(v / 180 * 100))}%;--c:${STATS[i][1]};"></i><b>${v}</b></div>`).join('');
}

// Zeigt eine Art. formId: Nummer der Form, sonst die Standardform. ability: nur
// beim Gegner bekannt, zaehlt dann bei den Schwaechen mit.
function selectPokeInfo(id, formId, ability) {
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
  $('pokeinfo-forms').onchange = e => selectPokeInfo(id, Number(e.target.value), ability);

  const types = monTypes(formId || id);
  $('pokeinfo-types').innerHTML = typeBadges(types);
  const eff = effectiveness(types, ability);
  $('eff-note').textContent = abilityMatters(ability) ? `mit ${abilityName(ability)}` : '';
  for (const [box, mult] of [['eff-4x', 4], ['eff-2x', 2], ['eff-half', 0.5], ['eff-quarter', 0.25], ['eff-immune', 0]]) {
    $(box).innerHTML = eff[mult].length ? `<div class="types">${typeBadges(eff[mult])}</div>` : '';
  }

  $('pokeinfo-stats').innerHTML = statRows(mon[1]);
  $('bst-value').textContent = mon[1].reduce((a, b) => a + b, 0);
  const rate = POKEDATA.catch[id];
  $('catchrate-value').textContent = rate;
  $('catchrate-chance').textContent = percent(catchChance(rate));
  $('catchrate-chance').title = CATCH_FULL;

  const [a1, a2, hidden] = mon[2];
  $('pokeinfo-abilities').innerHTML = [a1, a2 !== a1 && a2, hidden]
    .map((a, i) => a ? wikiBox(abilityName(a), i === 2 ? ' <span class="muted" style="font-weight:400;">· versteckt</span>' : '') : '').join('');

  _piMoves = [];
  for (let i = 0; i < mon[3].length; i += 2) {
    const [mName, mType] = POKEDATA.moves[mon[3][i + 1]];
    _piMoves.push({ level: mon[3][i], name: mName, type: POKEDATA.types[mType] });
  }
  updateMoves();
  $('pokeinfo-tms').innerHTML = machinesOf(formId || id).map(machineChip).join('');
  $('pokeinfo-output').style.display = 'block';
}

// Fangchance: Pokeball, kein Status, normales Gras. hp: Anteil der KP.
const CATCH_FULL = 'Mit einem normalen Pokéball bei vollen KP, ohne Statusproblem';
function percent(v) { return `${v.toFixed(1).replace('.', ',')} %`; }
function catchChance(rate, hp = 1) {
  const x = rate * (3 - 2 * hp) / 3;
  if (x >= 255) return 100;
  const y = Math.floor(65536 / Math.sqrt(Math.sqrt(255 / x)));
  return Math.min(100, Math.pow(y / 65536, GAME.shakes) * 100);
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
    el.innerHTML = '<div class="empty">Keine Attacken bei diesem Level.</div>';
    return;
  }
  const { heldSet, uncertainLevels } = simulateMoveset(available, level);
  const hint = uncertainLevels.size ? `
    <div class="hint">Auf ${[...uncertainLevels].sort((a, b) => a - b).map(l => 'Lv. ' + l).join(' und ')}
      liegen mehr Attacken, als in die vier Plätze passen. Welche davon das Pokémon behält, hängt von der
      Lernreihenfolge ab und lässt sich hier nicht sicher sagen — sie sind unten gelb umrandet.
      <b>Die tatsächlichen Attacken stehen im Gegner-Tab</b>, sobald das Pokémon im Spiel sichtbar ist.</div>` : '';
  // neueste oben; drei Zustaende: sicher dabei, unsicher, sicher verdraengt
  el.innerHTML = hint + [...available].reverse().map(m => {
    const unsure = uncertainLevels.has(m.level), held = heldSet.has(m.name), gone = !unsure && !held;
    return `
    <div class="move ${unsure ? 'unsure' : ''} ${gone ? 'gone' : ''}"
      title="${unsure ? 'Reihenfolge auf diesem Level nicht gesichert' : held ? 'Hat das Pokémon auf diesem Level' : 'Bereits verdrängt'}">
      <span>Lv. ${m.level}</span><b>${esc(m.name)}</b><span class="types">${typeBadges([m.type])}</span>
    </div>`;
  }).join('');
}

// Umschalter "Suche / Gegner je Spieler"
function renderPiTabs() {
  const tab = (slot, sym, label, color, pre = '') => `<button class="pi-subtab ${slot === piMode ? 'active' : ''}" onclick="showPiMode('${slot}')"
    ${color ? `style="--c:${color};"` : ''}>${icon(sym)}<span>${pre}${esc(label)}</span></button>`;
  document.getElementById('pi-subtabs').innerHTML = tab('search', 'search', 'Suche')
    + getPlayers().map(p => tab(p.slot, 'fight', SITE.players.length > 1 ? p.label : 'Gegner', p.color, SITE.players.length > 1 ? '<span class="wide">Gegner von </span>' : '')).join('');
}

function showPiMode(mode) {
  piMode = mode;
  _piShown = null;
  const show = (id, on) => { document.getElementById(id).style.display = on ? '' : 'none'; };
  const search = mode === 'search';
  show('pi-search-wrap', search);
  show('pi-learnset-box', search);
  show('pi-tm-box', search);
  show('pi-actual-moves-box', !search);
  document.getElementById('pi-enemy-slots').style.display = 'none';
  document.getElementById('pi-enemy-empty').style.display = 'none';
  document.getElementById('pi-enemy-state').style.display = 'none';
  renderPiTabs();
  if (!search) return refreshPiEnemy();
  const id = matchPokemon(document.getElementById('pokeinfo-search').value);
  if (id) selectPokeInfo(id);
  else { show('pokeinfo-output', false); show('pokeinfo-sprite', false); }
}

function setPiEnemy(slot, pid) {
  const st = _piEnemy[slot];
  if (!st) return;
  st.seen.add(pid);               // Klick deckt es auf
  st.shown = pid;
  refreshPiEnemy();
}

// Merkt sich je Kampf, wer schon zu sehen war und wen die Ansicht zeigt. Alles
// haengt an der PID: Reihenfolge und Laenge der Liste duerfen sich aendern.
function trackEnemy(slot, team, field) {
  let st = _piEnemy[slot];
  if (!st || !team.some(m => st.pids.has(m.pid))) st = _piEnemy[slot] = { pids: new Set(), seen: new Set(), field: [], shown: null };
  team.forEach(m => st.pids.add(m.pid));
  field.forEach(pid => st.seen.add(pid));
  // Wer neu aufs Feld kommt, wird gezeigt. Sonst bleibt die Auswahl, wie sie ist.
  const fresh = field.filter(pid => !st.field.includes(pid));
  if (fresh.length) st.shown = fresh[0];
  if (!team.some(m => m.pid === st.shown)) st.shown = team[0].pid;
  st.seen.add(st.shown);
  st.field = field;
  return st;
}

// Gegner-Ansicht. Folgt dem Pokemon, das gerade kaempft; ein Klick auf ein anderes
// gilt bis zum naechsten Wechsel. Noch nicht gesehene Pokemon eines Trainers
// bleiben verdeckt (kein Spoiler).
function refreshPiEnemy() {
  if (piMode === 'search') return;
  const $ = x => document.getElementById(x);
  const player = getPlayers().find(p => p.slot === piMode);
  const at = liveOf(piMode);
  const team = !at || isOffline(at) ? [] : at.enemyTeam.length ? at.enemyTeam : at.enemy ? [at.enemy] : [];
  const st = team.length ? trackEnemy(piMode, team, at.enemyField) : null;

  $('pi-enemy-slots').style.display = team.length > 1 ? 'flex' : 'none';
  rebuild($('pi-enemy-slots'), team.length < 2 ? '' : team.map(m => {
    const seen = st.seen.has(m.pid), ko = seen && hpInfo(m).ko, out = st.field.includes(m.pid);
    return `<button class="enemy-slot ${m.pid === st.shown ? 'on' : ''} ${ko ? 'dead' : ''}" onclick="setPiEnemy('${piMode}',${m.pid})" style="--c:${player.color};"
      title="${!seen ? 'Noch nicht gesehen — klicken zum Aufdecken' : esc(pokeName(m.species)) + (ko ? ' · besiegt' : out ? ' · kämpft gerade' : '')}">
      ${seen ? `<img class="sprite xs" src="${spriteUrl(formOf(m))}" alt=""> Lv. ${m.level ?? '?'}${out ? '<i class="out"></i>' : ''}` : '<q>?</q> verdeckt'}
    </button>`;
  }).join(''));

  $('pi-enemy-empty').style.display = team.length ? 'none' : 'block';
  $('pi-enemy-player-label').textContent = SITE.players.length > 1 ? 'bei ' + player.label : '';
  $('pi-enemy-state').style.display = team.length ? '' : 'none';
  if (!team.length) {
    $('pokeinfo-output').style.display = 'none';
    $('pokeinfo-sprite').style.display = 'none';
    _piShown = null;
    return;
  }
  const en = team.find(m => m.pid === st.shown), hp = hpInfo(en);
  const shown = [piMode, en.pid, en.species, en.form, en.ability, en.item, ...(en.moves || [])].join('|');
  if (_piShown !== shown) {                 // sonst: gleicher Gegner, nur KP und Level nachfuehren
    _piShown = shown;
    selectPokeInfo(en.species, formOf(en), en.ability);
    $('pi-actual-moves-box').style.display = '';
    // nur Faehigkeit und Item, die es wirklich hat
    if (en.ability) $('pokeinfo-abilities').innerHTML = wikiBox(abilityName(en.ability));
    if (en.item) $('pokeinfo-abilities').innerHTML += wikiBox(itemName(en.item), ' <span class="muted" style="font-weight:400;">· getragenes Item</span>');
    const moves = (en.moves || []).filter(m => m > 0);
    $('pi-actual-moves-list').innerHTML = moves.length ? moves.map(m => wikiBox(moveName(m))).join('')
      : '<div class="muted">Keine Attacken bekannt.</div>';
  }
  rebuild($('pi-enemy-state'), `<span class="lv">Lv. ${en.level ?? '?'}</span>${hpBar(en)}`);
  const wild = at.battleType === 'wild' && hp.has && !hp.ko;
  $('catchrate-chance').textContent = percent(catchChance(POKEDATA.catch[en.species], wild ? hp.ratio : 1));
  $('catchrate-chance').title = wild ? 'Mit einem normalen Pokéball bei den aktuellen KP, ohne Statusproblem' : CATCH_FULL;
}

// ══ STARTER ZUR WAHL ══
// Die drei Namen stammen aus der Randomizer-Logdatei; das Starter-Programm laedt sie
// hoch. Wer sie vorher sieht, dem ist die Ueberraschung genommen — darum liegt jeder in
// einem geschlossenen Ball, und erst der Klick zeigt etwas. Das gilt nur in diesem
// Browser und nur fuer diesen Run.
const STARTER_LEVEL = 5;
const BALL_PLACES = ['links', 'Mitte', 'rechts'];
const BALL = '<svg class="ball" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="21" fill="#e8eaf6"/><path d="M3 24a21 21 0 0 1 42 0z" fill="#ef5350"/><path d="M3 24h42" stroke="#0a0c13" stroke-width="4"/><circle cx="24" cy="24" r="21" fill="none" stroke="#0a0c13" stroke-width="3"/><circle cx="24" cy="24" r="6.5" fill="#e8eaf6" stroke="#0a0c13" stroke-width="4"/></svg>';

let _balls = null;                // { run, open: { "slot/0/Name": 1 offen, 2 auch die Endentwicklung } }
function openBalls() {
  if (!_balls || _balls.run !== currentRunId) {
    try { _balls = JSON.parse(localStorage.getItem(SITE.storage + '_starters')); } catch (e) { _balls = null; }
    if (!_balls || _balls.run !== currentRunId || !_balls.open) _balls = { run: currentRunId, open: {} };
  }
  return _balls.open;
}
function startersOf(slot) {
  return Object.values(data[SITE.key === 'solo' ? 'starters' : 'starters_' + slot] || {})
    .map((name, i) => ({ i, name, id: germanNameToId()[name], key: `${slot}/${i}/${name}` }));
}
// level: 0 verdecken, 1 aufdecken, 2 auch die Endentwicklung zeigen. Ohne i: alle dieses Spielers.
function openStarter(slot, level, i) {
  const open = openBalls();
  startersOf(slot).filter(s => i === undefined || s.i === i).forEach(s => {
    if (!level) delete open[s.key]; else open[s.key] = Math.max(level, open[s.key] || 0);
  });
  localStorage.setItem(SITE.storage + '_starters', JSON.stringify(_balls));
  renderStarters();
}
function selectStarter(id) {
  if (piMode !== 'search') showPiMode('search');
  selectPokeInfo(id);
  document.getElementById('pokeinfo-output').scrollIntoView?.({ behavior: 'smooth', block: 'start' });
}

// Letzte Stufen einer Art; mehrere z.B. bei Evoli
function finalStages(id) {
  const next = Object.keys(POKEDATA.evo).filter(k => POKEDATA.evo[k] === id);
  return next.length ? next.flatMap(k => finalStages(Number(k))) : [id];
}
const sum = list => list.reduce((a, b) => a + b, 0);

function finalStageBlock(id) {
  const last = finalStages(id);
  if (last[0] === id) return '<span class="muted">entwickelt sich nicht weiter</span>';
  const many = last.length > 2;                    // Evoli: nur eine Zeile je Pokemon
  return last.map(f => `
    <div class="final ${many ? 'many' : ''}">
      <button class="starter-name" onclick="selectStarter(${f})" title="Details anzeigen"><img class="sprite ${many ? 'xs' : 's'}" src="${spriteUrl(f)}" alt=""><b>${esc(pokeName(f))}</b></button>
      <div class="types">${typeBadges(monTypes(f), true)}</div>
      ${many ? '' : `<dl>${POKEDATA.mon[f][1].map((v, k) => `<div title="${STATS[k][0]}"><dt>${STAT_SHORT[k]}</dt><dd>${v}</dd></div>`).join('')}</dl>`}
      <span class="muted" title="Summe der Basiswerte">${many ? '' : 'Summe '}<b>${sum(POKEDATA.mon[f][1])}</b></span>
    </div>`).join('');
}

// Ein Spieler: je Starter eine Spalte, in jeder Zeile steht dasselbe nebeneinander.
function starterCompare(slot) {
  const open = openBalls();
  const list = startersOf(slot).map(s => {
    const mon = open[s.key] && POKEDATA.mon[s.id];
    if (!mon) return s;
    const abilities = [...new Set(mon[2].slice(0, 2).filter(Boolean))];       // die versteckte hat ein Starter nie
    const moves = [];
    for (let k = 0; k < mon[3].length; k += 2) moves.push({ level: mon[3][k], name: mon[3][k + 1] });
    return { ...s, stats: mon[1], total: sum(mon[1]), abilities,
      moves: simulateMoveset(moves, STARTER_LEVEL).held,
      eff: effectiveness(monTypes(s.id), abilities.length === 1 ? abilities[0] : undefined) };
  });
  const shown = list.filter(s => s.stats);
  const row = (label, cell, cls = '') => `<div class="cmp-label ${cls}">${label}</div>`
    + list.map(s => `<div class="cmp-cell ${cls}">${s.stats ? cell(s) : ''}</div>`).join('');
  // Nur hervorheben, wenn es etwas zu vergleichen gibt
  const best = value => {
    const all = shown.map(value), max = Math.max(...all);
    return s => all.length > 1 && value(s) === max && all.some(v => v < max) ? 'best' : '';
  };
  const number = (label, value, bar, cls = '') => {
    const top = best(value);
    return row(label, s => `<div class="stat ${top(s)}">${bar ? `<i style="--w:${Math.min(100, Math.round(value(s) / 180 * 100))}%;--c:${bar};"></i>` : ''}<b>${value(s)}</b></div>`, 'num ' + cls);
  };
  const weak = s => [[4, '4×'], [2, '2×']].filter(([m]) => s.eff[m].length)
    .map(([m, t]) => `<div class="weak"><b>${t}</b><div class="types">${typeBadges(s.eff[m], true)}</div></div>`).join('') || '<span class="muted">keine</span>';

  const place = i => list.length === 3 ? BALL_PLACES[i] : `Ball ${i + 1}`;
  const top = list.map(s => `<div class="cmp-top">
      <span class="label">${place(s.i)}</span>
      ${s.stats ? `<button class="starter-name" onclick="selectStarter(${s.id})" title="Details anzeigen"><img class="sprite" src="${spriteUrl(s.id)}" alt=""><b>${esc(s.name)}</b></button>
      <div class="types">${typeBadges(monTypes(s.id), true)}</div>`
      : open[s.key] ? `<div class="sprite empty">?</div><b>${esc(s.name)}</b><span class="muted">unbekannter Name</span>`
      : `<button class="closed" onclick="openStarter('${slot}',1,${s.i})" aria-label="Starter aufdecken: ${place(s.i)}">${BALL}<span>Aufdecken</span></button>`}
    </div>`).join('');

  return `<div class="cmp" style="--n:${list.length};">
    <div class="cmp-label"></div>${top}
    ${!shown.length ? '' : row('Schwächen', weak)
      + STATS.map(([label, color], k) => number(label, s => s.stats[k], color)).join('')
      + number('Summe', s => s.total, '', 'last')
      + row('Fähigkeit', s => s.abilities.map(a => wikiLink(abilityName(a))).join('<span class="muted"> oder </span>'))
      + row(`Attacken auf Lv. ${STARTER_LEVEL}`, s => s.moves.map(m => `<a class="tm" style="--c:${TYPE_COLORS[POKEDATA.types[POKEDATA.moves[m][1]]]};" href="${wikiUrl(moveName(m))}" target="_blank" rel="noopener" title="Im PokéWiki öffnen">${esc(moveName(m))}</a>`).join(''), 'moves')
      + row('Endentwicklung', s => open[s.key] > 1 ? finalStageBlock(s.id)
          : `<button class="btn small" onclick="openStarter('${slot}',2,${s.i})">Zeigen</button>`)}
  </div>`;
}

function renderStarters() {
  const box = document.getElementById('pi-starters-box'), open = openBalls();
  // Wer schon gewaehlt hat, braucht den Kasten nicht mehr — die anderen noch
  const sets = getPlayers().map(p => ({ ...p, list: startersOf(p.slot) })).filter(p => p.list.length && !starterChosen(p.slot));
  box.style.display = sets.length ? '' : 'none';
  rebuild(box, sets.map(p => {
    const all = p.list.every(s => open[s.key]), any = p.list.some(s => open[s.key]);
    return `<div class="panel ${SITE.players.length > 1 ? 'player' : ''} ${any ? 'open' : ''}" style="--c:${p.color};">
      <div class="head">Starter${SITE.players.length > 1 ? ' von ' + esc(p.label) : ' zur Wahl'}
        <span class="end">${all ? '' : `<button class="btn small" onclick="openStarter('${p.slot}',1)">Alle aufdecken</button>`}
        ${any ? `<button class="btn small" onclick="openStarter('${p.slot}',0)">Verdecken</button>` : ''}</span></div>
      ${starterCompare(p.slot)}
    </div>`;
  }).join(''));
}

// ══ KARTE + DETAILFENSTER FUER EIN GEFANGENES POKEMON ══
function hpInfo(m) {
  const has = typeof m.curHP === 'number' && m.maxHP > 0;
  const ratio = has ? Math.max(0, Math.min(1, m.curHP / m.maxHP)) : 1;
  return { has, ratio, ko: has && m.curHP === 0, color: ratio > 0.5 ? '#a5d6a7' : ratio > 0.2 ? '#ffd54f' : '#ef5350' };
}
function hpBar(m) {
  const hp = hpInfo(m);
  return hp.has ? `<div class="hp" style="--hp:${hp.color};--w:${hp.ratio * 100}%;"><span></span>${m.curHP}/${m.maxHP}</div>` : '';
}

function liveMonCard(m, isMarkedDead) {
  const name = pokeName(m.species), dead = hpInfo(m).ko || isMarkedDead;
  return `
    <div class="mon ${dead ? 'dead' : ''}">
      <img class="sprite s" src="${spriteUrl(formOf(m))}" alt="">
      <div>
        <div class="mon-name"><b class="cut">${esc(m.nick || name)}</b><small class="cut">${m.nick ? esc(name) : ''}</small><span class="lv">Lv. ${m.level ?? '?'}</span></div>
        <div class="types">${typeBadges(monTypes(formOf(m)), true)}</div>
        ${hpBar(m)}
      </div>
    </div>`;
}

// Detail zu einem Pokemon aus Team/Box eines Spielers
function showLiveDetail(slot, source, idx) {
  const at = liveOf(slot), m = at && at[source][idx];
  if (!m) return;
  const where = source === 'team' ? `Team, Platz ${idx + 1}` : `PC-Box ${m.box ?? '?'}, Platz ${m.slot ?? idx + 1}`;
  const player = getPlayers().find(p => p.slot === slot);
  showMonDetail(m, SITE.players.length > 1 ? `${player.label} · ${where}` : where, slot);
}

function hideMonDetail() {
  document.getElementById('mon-detail-modal').style.display = 'none';
}
function showMonDetail(m, title, slot) {
  const form = formOf(m), name = pokeName(m.species), mon = POKEDATA.mon[form];
  const types = monTypes(form), eff = effectiveness(types, m.ability);
  const tms = slot ? usableMachines(slot, m) : [];
  const moves = (m.moves || []).filter(x => x > 0);
  const row = (label, list, color) => !list.length ? ''
    : `<div class="eff" data-label="${label}" style="--c:${color};padding:3px 0;"><div class="types">${typeBadges(list, true)}</div></div>`;
  document.getElementById('mon-detail-modal-title').textContent = title;
  document.getElementById('mon-detail-body').innerHTML = `
    <div class="detail-top ${hpInfo(m).ko ? 'dead' : ''}">
      <img class="sprite" src="${spriteUrl(form)}" alt="">
      <div>
        <div style="font-weight:700;font-size:20px;">${m.nick ? esc(m.nick) : wikiLink(name)}</div>
        <div class="muted">${m.nick ? wikiLink(name) + ' · ' : ''}#${String(m.species).padStart(3, '0')}${m.level ? ` · <span class="lv">Lv. ${m.level}</span>` : ''}</div>
        ${hpBar(m)}
        <div class="types" style="margin-top:6px;">${typeBadges(types)}</div>
      </div>
    </div>
    <div class="cols" style="grid-template-columns:1fr 1fr;gap:10px;">
      <div class="detail-box"><div class="label">Item</div>${m.item ? wikiLink(itemName(m.item)) : '–'}</div>
      <div class="detail-box"><div class="label">Fähigkeit</div>${m.ability ? wikiLink(abilityName(m.ability)) : '–'}</div>
    </div>
    <div class="detail-box"><div class="label">Attacken</div>
      ${moves.length ? `<div class="moves4">${moves.map(x => wikiBox(moveName(x))).join('')}</div>` : '<div class="muted">Keine Daten</div>'}
    </div>
    ${tms.length ? `<div class="detail-box"><div class="label">Könnte es jetzt lernen (TMs und VMs im Beutel)</div><div class="types">${tms.map(machineChip).join('')}</div></div>` : ''}
    ${mon ? `
    <div class="detail-box"><div class="label">Schwächen und Resistenzen${abilityMatters(m.ability) ? ` · mit ${esc(abilityName(m.ability))}` : ''}</div>
      ${row('4×', eff[4], '#ff6b66')}${row('2×', eff[2], '#ff8a5c')}${row('½', eff[0.5], '#7ccf80')}${row('¼', eff[0.25], '#4dc2b5')}${row('0×', eff[0], '#929dcc')}
    </div>
    <div class="detail-box stack" style="gap:5px;"><div class="label">Basiswerte · gesamt ${mon[1].reduce((a, b) => a + b, 0)}</div>${statRows(mon[1])}</div>` : ''}`;
  document.getElementById('mon-detail-modal').style.display = 'flex';
}
