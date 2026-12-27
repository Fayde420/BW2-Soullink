// Items-Reiter: Wo liegt was, was fehlt noch, was steckt im Beutel, wer lernt welche TM?
// Gemeinsam fuer Trio, Duo und Solo. Die Bridge liefert dafuer:
//   items_<slot>       { list: "Item.Zone+Art,...", allVm }   einmal, aus der ROM (bw2_rom.py, hgss_rom.py)
//   autoTeam_<slot>    bag: "Item:Anzahl,..."  got: je Fundort ein Bit "eingesammelt"
// Der Randomizer mischt die Items — die Fundorte gelten also je Spieler.

// Erst die TMs, dann die VMs: dieselbe Reihenfolge wie POKEDATA.tms
const MACHINES = POKEDATA.tms.map(([item, move], i) => (
  { i, item, move, nr: i < GAME.tms ? 'TM' + String(i + 1).padStart(2, '0') : 'VM0' + (i - GAME.tms + 1), vm: i >= GAME.tms }));
const MACHINE_OF_ITEM = Object.fromEntries(MACHINES.map(t => [t.item, t]));

const between = (id, ...ranges) => ranges.some(([a, b]) => id >= a && id <= b);
const EVOLUTION_ITEMS = new Set([221, 226, 227, 233, 235, 252, 321, 322, 323, 324, 325, 326, 327, 537]);
const ITEM_FILTERS = {
  tm: ['TMs & VMs', id => id in MACHINE_OF_ITEM],
  evo: ['Entwicklung', id => between(id, [80, 85], [107, 110]) || EVOLUTION_ITEMS.has(id)],
  hold: ['Zum Tragen', id => between(id, [112, 112], [116, 119], [135, 136], [213, 327], [537, 564])],
  up: ['Bonbons & Vitamine', id => between(id, [45, 53])],
  all: ['Alles', () => true],
};
const PLACE_KINDS = { b: '', h: 'versteckt', g: 'Geschenk', s: 'Laden' };

// Nur fuer diesen Browser: wessen Items, und ob die Fundorte zu sehen sind
const _itemPrefs = (() => {
  try { return JSON.parse(localStorage.getItem(SITE.storage + '_items')) || {}; } catch (e) { return {}; }
})();
let _itemFilter = 'tm', _itemOpen = null;

function setItemPref(key, value) {
  _itemPrefs[key] = value;
  localStorage.setItem(SITE.storage + '_items', JSON.stringify(_itemPrefs));
  renderItems();
}
function showItemsOf(slot)      { _itemOpen = null; setItemPref('slot', slot); }
function hideItemPlaces(hide)   { setItemPref('hide', hide); }
function setItemFilter(filter)  { _itemFilter = filter; _itemOpen = null; renderItems(); }
function toggleItem(id)         { _itemOpen = _itemOpen === id ? null : id; renderItems(); }

// ══ FUNDORTE ══
function romOf(slot) { return data[SITE.key === 'solo' ? 'items' : 'items_' + slot] || {}; }

const _itemLists = {};            // slot -> { raw, spots }: die Liste ist lang und aendert sich nie
function itemSpots(slot) {
  const raw = String(romOf(slot).list || ''), old = _itemLists[slot];
  if (!old || old.raw !== raw) {
    _itemLists[slot] = { raw, spots: raw.split(',').map((t, i) => ({ i, m: /^(\d+)\.(\d+)([bhgs])$/.exec(t) }))
      .filter(s => s.m).map(({ i, m }) => ({ i, item: Number(m[1]), place: ZONES[m[2]] || '?', kind: m[3] })) };
  }
  // Nur Baelle und Verstecktes: ob es ein Geschenk schon gab, verraet das Spiel nicht.
  const got = String((liveOf(slot) || {}).got || '');
  return _itemLists[slot].spots.map(s => ({
    ...s, got: 'bh'.includes(s.kind) && !!(parseInt(got[s.i >> 2], 16) >> (s.i & 3) & 1) }));
}

// ══ WER LERNT WAS? ══
function machinesOf(form, allVm = SITE.players.some(p => romOf(p.slot).allVm)) {
  const bits = POKEDATA.tm[form] || '';
  return MACHINES.filter(t => (t.vm && allVm) || parseInt(bits[t.i >> 2] || '0', 16) >> (t.i & 3) & 1);
}
// TMs im Beutel, die dieses Pokemon lernen kann und noch nicht kennt
function usableMachines(slot, m) {
  const at = liveOf(slot);
  return !at ? [] : machinesOf(formOf(m), !!romOf(slot).allVm).filter(t => at.bag.has(t.item) && !(m.moves || []).includes(t.move));
}
function moveType(move) { return POKEDATA.types[(POKEDATA.moves[move] || [])[1]] || 'normal'; }
function machineChip(t) {
  const name = moveName(t.move);
  return `<a class="tm" href="${wikiUrl(name)}" target="_blank" rel="noopener" style="--c:${TYPE_COLORS[moveType(t.move)]};" title="Im PokéWiki öffnen"><small>${t.nr}</small>${esc(name)}</a>`;
}
function isFallen(slot, m) {
  return hpInfo(m).ko || !!(data.deadPids || {})[m.pid]
    || (data.links || []).some(l => l.dead[slot] && l[slot + '_pid'] === m.pid);
}
function machineLearners(slot, t) {
  const can = monsOf(slot).filter(m => !isFallen(slot, m) && machinesOf(formOf(m), !!romOf(slot).allVm).includes(t));
  return can.length ? can.map(m => {
    const knows = (m.moves || []).includes(t.move);
    return `<span class="learner ${knows ? 'knows' : ''}"><img class="sprite xs" src="${spriteUrl(formOf(m))}" alt="">
      <span><b>${esc(m.nick || pokeName(m.species))}</b><small>${knows ? 'kennt sie schon' : m.box ? 'Box' : 'Team'}</small></span></span>`;
  }).join('') : '<span class="muted">Aus Team und Box kann sie niemand lernen.</span>';
}

// ══ ANZEIGE ══
// Gleiche Fundorte zusammenfassen: "Route 4 (2×)"
function placeTags(spots) {
  const groups = new Map();
  for (const s of spots) {
    const key = [s.place, s.kind, s.got].join('|');
    if (!groups.has(key)) groups.set(key, { ...s, n: 0 });
    groups.get(key).n++;
  }
  return [...groups.values()].sort((a, b) => a.got - b.got).map(s => `<span class="spot ${s.got ? 'got' : ''}" ${s.got ? 'title="Schon eingesammelt"' : ''}>${
    s.got ? icon('check') : ''}${esc(s.place)}${s.n > 1 ? ` ${s.n}×` : ''}${PLACE_KINDS[s.kind] ? ` <small>${PLACE_KINDS[s.kind]}</small>` : ''}</span>`).join('');
}
function bagCount(n) { return n > 999 ? '∞' : n + '×'; }

function itemRow(id, spots, slot, bag, known) {
  const t = MACHINE_OF_ITEM[id], n = bag.get(id) || 0, open = t && _itemOpen === id;
  const places = _itemPrefs.hide || !known ? '' : placeTags(spots)
    || (n ? '' : '<span class="muted">Kein Fundort in der ROM — gibt es z.B. gegen Gewinnpunkte.</span>');
  return `
    <div class="item ${n ? 'have' : ''}">
      <${t ? `button onclick="toggleItem(${id})" aria-expanded="${!!open}" title="Wer kann das lernen?"` : 'div'} class="item-name">
        ${t ? `<small>${t.nr}</small><b>${esc(moveName(t.move))}</b>${typeBadges([moveType(t.move)], true)}` : `<b>${esc(itemName(id))}</b>`}
      </${t ? 'button' : 'div'}>
      <div class="spots">${places}</div>
      <span class="item-state">${n ? `${icon('bag')} ${t ? 'im Beutel' : bagCount(n)}` : ''}</span>
      ${open ? `<div class="learners">${machineLearners(slot, t)}</div>` : ''}
    </div>`;
}

// Was liegt am Ort, an dem der Spieler gerade steht?
function itemsHere(slot, spots) {
  const at = liveOf(slot), place = at && ZONES[autoMapKey(at)];
  if (!place) return '';
  const here = spots.filter(s => s.place === place && 'bh'.includes(s.kind)), left = here.filter(s => !s.got);
  const hidden = left.filter(s => s.kind === 'h').length;
  return `
    <div class="panel">
      <div class="head" style="margin-bottom:${left.length && !_itemPrefs.hide ? 10 : 0}px;"><span class="cut">${esc(place)}</span>
        <span class="end">${!here.length ? 'hier liegt nichts' : left.length ? `${here.length - left.length} von ${here.length} eingesammelt` : `alles eingesammelt ${icon('check')}`}</span></div>
      ${!left.length ? '' : _itemPrefs.hide
        ? `<div class="muted">Hier ${left.length === 1 ? 'liegt noch 1 Item' : `liegen noch ${left.length} Items`}${hidden ? `, davon ${hidden} versteckt` : ''}.</div>`
        : `<div class="spots">${left.map(s => { const t = MACHINE_OF_ITEM[s.item]; return `<span class="spot">${
          t ? `<b>${t.nr}</b> ${esc(moveName(t.move))}` : esc(itemName(s.item))}${s.kind === 'h' ? ' <small>versteckt</small>' : ''}</span>`; }).join('')}</div>`}
    </div>`;
}

function renderItems() {
  const $ = id => document.getElementById(id);
  if (!$('tab-items').classList.contains('active')) return;
  const players = getPlayers();
  const slot = (players.find(p => p.slot === _itemPrefs.slot) || players.find(p => romOf(p.slot).list || liveOf(p.slot)) || players[0]).slot;
  rebuild($('item-players'), players.length < 2 ? '' : players.map(p => `
    <button class="pi-subtab ${p.slot === slot ? 'active' : ''}" onclick="showItemsOf('${p.slot}')" style="--c:${p.color};">${esc(p.label)}</button>`).join(''));

  const spots = itemSpots(slot), known = spots.length > 0, bag = (liveOf(slot) || {}).bag || new Map();
  $('item-hint').style.display = known ? 'none' : 'block';
  $('item-hint').innerHTML = `<b>${bag.size ? 'Fundorte fehlen noch' : 'Noch keine Item-Daten'}</b><br>
    Der BW2-Tracker-Starter (ab Version ${GAME.starterVersion}) liest sie beim nächsten <b>Starten</b> aus der ROM.`;
  $('item-body').style.display = known || bag.size ? '' : 'none';
  $('item-hide').checked = !!_itemPrefs.hide;
  if (!known && !bag.size) return;

  rebuild($('item-here'), known ? itemsHere(slot, spots) : '');
  rebuild($('item-filters'), Object.entries(ITEM_FILTERS).map(([key, [label]]) =>
    `<button class="chip ${key === _itemFilter ? 'on' : ''}" onclick="setItemFilter('${key}')">${esc(label)}</button>`).join(''));

  const at = new Map([...bag.keys()].map(id => [id, []]));
  if (_itemFilter === 'tm' && known) MACHINES.forEach(t => at.set(t.item, []));
  for (const s of spots) at.set(s.item, [...(at.get(s.item) || []), s]);
  const nr = id => (MACHINE_OF_ITEM[id] || {}).i, label = id => nr(id) !== undefined
    ? `${MACHINE_OF_ITEM[id].nr} ${moveName(MACHINE_OF_ITEM[id].move)}` : itemName(id);
  const q = $('item-search').value.trim().toLowerCase(), missing = $('item-missing').checked;
  const list = [...at.keys()].filter(id => ITEM_FILTERS[_itemFilter][1](id))
    .filter(id => !missing || (id in MACHINE_OF_ITEM ? !bag.has(id) : at.get(id).some(s => !s.got && 'bh'.includes(s.kind))))
    .filter(id => !q || label(id).toLowerCase().includes(q) || (!_itemPrefs.hide && at.get(id).some(s => s.place.toLowerCase().includes(q))))
    .sort((a, b) => (nr(a) ?? 999) - (nr(b) ?? 999) || label(a).localeCompare(label(b), 'de'));
  rebuild($('item-list'), list.map(id => itemRow(id, at.get(id), slot, bag, known)).join('') || '<div class="empty">Nichts gefunden.</div>');
}
