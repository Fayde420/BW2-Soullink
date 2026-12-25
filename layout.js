// HTML-Teile, die Trio, Duo und Solo gemeinsam haben. Wird als Text an <body>
// angehaengt, bevor die Kerne starten — so gibt es jede Stelle nur einmal.

// Symbole als Linien statt Emojis: die sehen auf jedem Geraet anders aus und
// nehmen die Textfarbe nicht an. In HTML: <svg class="i"><use href="#i-team"/></svg>
const ICONS = {
  search: '<circle cx="11" cy="11" r="7"/><path d="M16 16l5 5"/>',
  team: '<circle cx="12" cy="12" r="9"/><path d="M3 12h6M15 12h6"/><circle cx="12" cy="12" r="3"/>',
  link: '<path d="M10 14a4.2 4.2 0 0 0 6 0l3.5-3.5a4.2 4.2 0 0 0-6-6L12 6M14 10a4.2 4.2 0 0 0-6 0l-3.5 3.5a4.2 4.2 0 0 0 6 6L12 18"/>',
  grass: '<path d="M12 21V8M12 21C11 15 8 12 3 11c0 6 3 10 9 10zM12 21c1-6 4-9 9-10 0 6-3 10-9 10zM12 8c-2-2-2-4 0-6 2 2 2 4 0 6z"/>',
  map: '<path d="M9 4L3 6.5v14L9 18l6 2.5 6-2.5V4l-6 2.5zM9 4v14M15 6.5v14"/>',
  medal: '<circle cx="12" cy="15" r="6"/><path d="M8 3l3 6M16 3l-3 6M12 13v4"/>',
  runs: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  fight: '<path d="M4 4l12 12M20 4L8 16M5 14l5 5M19 14l-5 5M7 17l-3 3M17 17l3 3"/>',
  bag: '<path d="M6 9h12l1.5 11h-15zM9 9V7a3 3 0 0 1 6 0v2"/>',
  table: '<path d="M4 4h16v16H4zM4 10h16M10 4v16"/>',
  skull: '<path d="M7 17a8 8 0 1 1 10 0v4H7zM10 21v-2M14 21v-2"/><circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/>',
  folder: '<path d="M3 6h6l2 2h10v11H3z"/>',
  edit: '<path d="M4 20l1-4L16 5l3 3L8 19z"/>',
  trash: '<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  undo: '<path d="M4 9h10a5.5 5.5 0 0 1 0 11h-4M4 9l4-4M4 9l4 4"/>',
  check: '<path d="M5 12l5 5 9-10"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
};
function icon(name) { return `<svg class="i" aria-hidden="true"><use href="#i-${name}"></use></svg>`; }

// Fenster ueber der Seite. JS blendet es ueber style.display ein und aus.
function modal(id, title, body, width = 620) {
  return `
<div id="${id}" class="modal" style="display:none;" onclick="if(event.target===this)this.style.display='none'">
  <div class="modal-box" role="dialog" aria-modal="true" style="--width:${width}px;">
    <div class="modal-head"><span id="${id}-title">${title}</span>
      <button class="btn icon" title="Schließen" onclick="this.closest('.modal').style.display='none'">${icon('close')}</button></div>
    ${body}
  </div>
</div>`;
}
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') document.querySelectorAll('.modal').forEach(m => { m.style.display = 'none'; });
});

document.title = SITE.title + ' – Pokémon Schwarz 2';
document.getElementById('site-title').textContent = SITE.title;
document.querySelector('header').insertAdjacentHTML('beforeend', `
<p id="account" style="display:none;">Angemeldet als <b id="account-name"></b> · <a href="#" onclick="logout();return false">Abmelden</a></p>`);
document.body.insertAdjacentHTML('beforeend', `
<svg style="display:none;">${Object.entries(ICONS).map(([n, d]) => `<symbol id="i-${n}" viewBox="0 0 24 24">${d}</symbol>`).join('')}</svg>

<!-- ══ POKÉMON ══ -->
<div id="tab-pokemon" class="tab active">
  <div class="pi-bar">
    <div id="pi-subtabs"></div>
    <button class="btn" onclick="document.getElementById('img-lightbox').style.display='flex'">${icon('table')} Typentabelle</button>
  </div>
  <!-- sichtbar im Such-Modus -->
  <div id="pi-search-wrap" class="poke-dropdown-wrap">
    <input class="poke-search" id="pokeinfo-search" type="text" placeholder="Pokémon suchen…" aria-label="Pokémon suchen" autocomplete="off"
      oninput="pokeDrop(this, id => selectPokeInfo(id))" onfocus="this.select();pokeDrop(this, id => selectPokeInfo(id))"
      onkeydown="if(event.key==='Enter')pickPokemon(matchPokemon(this.value))" onblur="closePokeDrop()">
  </div>
  <!-- Starter zur Wahl, verdeckt (aus der Randomizer-Logdatei) -->
  <div id="pi-starters-box" style="display:none;"></div>
  <!-- Auswahl, wenn ein Trainer mehrere Pokémon hat -->
  <div id="pi-enemy-slots" style="display:none;"></div>
  <div id="pi-enemy-empty" class="panel empty" style="display:none;">
    <b>Kein Gegner im Kampf</b><br>
    Sobald ein Kampf <span id="pi-enemy-player-label"></span> läuft, erscheint hier das gegnerische Pokémon.
  </div>

  <div id="pokeinfo-output" style="display:none;">
    <div class="pi-grid">
      <div class="stack">
        <div class="panel pi-hero">
          <img id="pokeinfo-sprite" class="sprite" src="" alt="" style="display:none;">
          <a id="pokeinfo-wikilink" href="#" target="_blank" rel="noopener" title="Im PokéWiki öffnen"></a>
          <div id="pokeinfo-types" class="types"></div>
          <div id="pi-enemy-state" style="display:none;"></div>
          <div id="pokeinfo-forms-wrap" style="display:none;margin-bottom:12px;">
            <select id="pokeinfo-forms" class="field" aria-label="Form"></select>
          </div>
          <div class="pi-facts">
            <div><span class="label">Fangrate</span><b><span id="catchrate-value"></span> <small id="catchrate-chance"></small></b></div>
            <div><span class="label">Basiswerte gesamt</span><b id="bst-value"></b></div>
          </div>
        </div>
        <div class="panel stack" id="pokeinfo-stats"></div>
      </div>

      <div class="stack">
        <div class="panel">
          <div class="head">Schwächen und Resistenzen <span id="eff-note" class="end"></span></div>
          <div id="eff-4x" class="eff" data-label="4×" style="--c:#ff6b66;"></div>
          <div id="eff-2x" class="eff" data-label="2×" style="--c:#ff8a5c;"></div>
          <div id="eff-half" class="eff" data-label="½" style="--c:#7ccf80;"></div>
          <div id="eff-quarter" class="eff" data-label="¼" style="--c:#4dc2b5;"></div>
          <div id="eff-immune" class="eff" data-label="0×" style="--c:#929dcc;"></div>
        </div>
        <!-- Aktuelles Moveset: nur im Gegner-Modus -->
        <div id="pi-actual-moves-box" class="panel" style="display:none;">
          <div class="head">Attacken des Gegners</div>
          <div id="pi-actual-moves-list" class="moves4"></div>
        </div>
        <div class="panel">
          <div class="head">Fähigkeiten</div>
          <div id="pokeinfo-abilities" class="moves4"></div>
        </div>
        <!-- Lernset: nur im Such-Modus -->
        <div id="pi-learnset-box" class="panel">
          <div class="head">Attacken bei Level</div>
          <div class="level">
            <input type="range" id="level-slider" min="1" max="100" value="50" aria-label="Level" oninput="syncLevelInput('slider')">
            <input type="number" id="level-input" class="field" min="1" max="100" value="50" aria-label="Level"
              oninput="syncLevelInput('number')" onwheel="this.blur()">
          </div>
          <div id="pokeinfo-moves" class="stack" style="gap:5px;"></div>
        </div>
        <div id="pi-tm-box" class="panel">
          <div class="head">Lernt per TM und VM</div>
          <div id="pokeinfo-tms" class="types"></div>
        </div>
      </div>
    </div>
  </div>
</div>

<!-- ══ ROUTEN ══ -->
<div id="tab-routen" class="tab">
  <div class="table-wrapper">
    <table>
      <thead><tr><th>Route / Ort</th><th>Typ</th><th>Encounter-Methode</th><th>Status</th><th>Notiz</th></tr></thead>
      <tbody id="route-body"></tbody>
    </table>
  </div>
</div>

<!-- ══ ITEMS ══ -->
<div id="tab-items" class="tab">
  <div id="item-players" class="item-bar"></div>
  <div id="item-hint" class="panel empty" style="display:none;"></div>
  <div id="item-body">
    <div id="item-here"></div>
    <div class="item-bar">
      <div id="item-filters" class="item-bar"></div>
      <input id="item-search" class="field" type="search" placeholder="Item, Attacke oder Ort suchen…" aria-label="Item suchen" autocomplete="off" oninput="renderItems()">
      <label><input type="checkbox" id="item-missing" onchange="renderItems()">nur fehlende</label>
      <label><input type="checkbox" id="item-hide" onchange="hideItemPlaces(this.checked)">Fundorte verbergen</label>
    </div>
    <div id="item-list" class="stack"></div>
  </div>
</div>

<!-- ══ GYM ══ -->
<div id="tab-gym" class="tab">
  <div class="gym-grid" id="gym-grid"></div>
</div>

<!-- Auswahlliste für alle Pokémon-Felder -->
<div class="poke-list" id="poke-drop" onmousedown="event.preventDefault()"></div>

<!-- Meldung bei fehlgeschlagenem Speichern -->
<div id="write-error" style="display:none;"></div>

<div id="img-lightbox" class="modal" onclick="this.style.display='none'" style="display:none;cursor:zoom-out;">
  <img src="img/typen.png" alt="Typen-Tabelle Gen 5" loading="lazy">
</div>

${modal('run-overview-modal', 'Runs', `
    <div id="folder-bar"></div>
    <div id="folder-settings"></div>
    <div style="display:flex;gap:8px;margin-bottom:14px;">
      <input id="new-run-name" class="field" type="text" placeholder="Name für einen neuen Run" aria-label="Name für einen neuen Run" maxlength="60"
        style="flex:1;" onkeydown="if(event.key==='Enter') createRun()">
      <button class="btn-primary" onclick="createRun()">Erstellen</button>
    </div>
    <div id="run-list" class="stack"></div>`, 720)}

${modal('mapmap-modal', 'Map-Zuordnungen', '<div id="mapmap-list" class="stack"></div>', 540)}

${modal('mon-detail-modal', '', '<div id="mon-detail-body"></div>', 540)}

<!-- ══ VERBINDEN + ANMELDEN ══ -->
<div id="loading-overlay" class="cover" style="z-index:99999;">
  <div class="spinner"></div>
  <div id="loading-text" class="muted">Verbinde…</div>
</div>

<div id="password-screen" class="cover" style="z-index:100000;">
  <div class="panel login">
    <h2 id="pw-title"></h2>
    <select id="pw-name" class="field" aria-label="Name" onchange="document.getElementById('pw-input').focus()" style="display:none;"></select>
    <input id="pw-input" class="field" type="password" placeholder="Passwort" aria-label="Passwort"
      onkeydown="if(event.key==='Enter') checkPassword()">
    <div id="pw-error" role="alert" style="display:none;"></div>
    <button class="btn-primary" onclick="checkPassword()">Einloggen</button>
  </div>
</div>
`);
document.getElementById('pw-title').textContent = SITE.title;
