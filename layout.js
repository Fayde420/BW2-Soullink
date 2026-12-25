// HTML-Teile, die Trio, Duo und Solo gemeinsam haben. Wird als Text an <body>
// angehaengt, bevor die Kerne starten — so gibt es jede Stelle nur einmal.
document.title = SITE.title + ' – Pokémon Schwarz 2';
document.getElementById('site-title').textContent = SITE.title;
document.body.insertAdjacentHTML('beforeend', `
<!-- ══ POKÉMON ══ -->
<div id="tab-pokemon" class="tab active">
  <p class="section-title">Pokémon-Info</p>
  <div style="max-width:700px;margin:0 auto;">
    <!-- Suche / Gegner je Spieler -->
    <div id="pi-subtabs" style="display:flex;justify-content:center;gap:6px;margin-bottom:14px;flex-wrap:wrap;"></div>
    <!-- Typen-Tabelle (klickbar für Vollbild) -->
    <div style="text-align:center;margin-bottom:20px;">
      <img src="img/typen.png" alt="Typen-Tabelle Gen 5" onclick="document.getElementById('img-lightbox').style.display='flex'"
        style="max-width:100%;max-height:220px;border-radius:8px;object-fit:contain;cursor:zoom-in;transition:opacity 0.2s;" onmouseover="this.style.opacity=0.85" onmouseout="this.style.opacity=1">
    </div>
    <!-- Sprite -->
    <div style="text-align:center;margin-bottom:20px;min-height:130px;display:flex;align-items:center;justify-content:center;">
      <img id="pokeinfo-sprite" src="" alt="" style="width:120px;height:120px;image-rendering:pixelated;display:none;">
    </div>
    <!-- Search (sichtbar im Such-Modus) -->
    <div id="pi-search-wrap" class="poke-dropdown-wrap" style="margin-bottom:20px;">
      <input class="poke-search" id="pokeinfo-search" type="text" placeholder="Pokémon suchen..." autocomplete="off"
        oninput="pokeDrop(this, id => selectPokeInfo(id))" onfocus="this.select();pokeDrop(this, id => selectPokeInfo(id))"
        onkeydown="if(event.key==='Enter')pickPokemon(matchPokemon(this.value))" onblur="closePokeDrop()" style="font-size:15px;padding:10px 14px;">
    </div>
    <!-- Starter dieses Runs (aus der Randomizer-Logdatei) -->
    <div id="pi-starters-box" style="display:none;margin-bottom:14px;"></div>
    <!-- Gegner-Slot-Picker (sichtbar wenn Trainer mit mehreren Pokémon) -->
    <div id="pi-enemy-slots" style="display:none;justify-content:center;gap:6px;margin-bottom:12px;flex-wrap:wrap;"></div>
    <!-- Gegner-Placeholder (sichtbar im Gegner-Modus wenn kein Gegner) -->
    <div id="pi-enemy-empty" style="display:none;text-align:center;margin-bottom:14px;padding:24px;background:var(--surface);border:1px solid var(--border);border-radius:8px;">
      <div style="color:var(--muted);font-size:13px;">⚔ Kein Gegner im Kampf</div>
      <div style="color:var(--muted);font-size:11px;margin-top:6px;">Sobald ein Wild- oder Trainer-Kampf <span id="pi-enemy-player-label"></span> läuft, erscheint hier das gegnerische Pokémon.</div>
    </div>
    <!-- Info output -->
    <div id="pokeinfo-output" style="display:none;">
      <!-- Reflink -->
      <div style="text-align:center;margin-bottom:12px;">
        <a id="pokeinfo-wikilink" href="#" target="_blank" rel="noopener" style="font-family:'Press Start 2P',monospace;font-size:11px;color:var(--accent);text-decoration:none;border-bottom:1px solid var(--accent);padding-bottom:2px;"
          onmouseover="this.style.color='var(--text)'" onmouseout="this.style.color='var(--accent)'"></a>
      </div>
      <!-- Formen Dropdown -->
      <div id="pokeinfo-forms-wrap" style="display:none;text-align:center;margin-bottom:16px;">
        <select id="pokeinfo-forms"
          style="background:var(--surface2);border:1px solid var(--accent);color:var(--accent);padding:6px 14px;border-radius:4px;font-family:'Exo 2',sans-serif;font-size:13px;font-weight:700;cursor:pointer;">
        </select>
      </div>
      <div id="pokeinfo-types" style="display:flex;gap:8px;justify-content:center;margin-bottom:16px;flex-wrap:wrap;"></div>

      <!-- Haupt-Layout: Stats links | Rest rechts -->
      <div class="pi-columns">

        <!-- Stats (links, hochkant) -->
        <div class="pi-stats">
          <div style="font-family:'Press Start 2P',monospace;font-size:9px;color:var(--muted);letter-spacing:1px;margin-bottom:12px;">STATS</div>
          <div id="pokeinfo-stats" style="display:flex;flex-direction:column;gap:6px;"></div>
          <div style="margin-top:10px;padding-top:8px;border-top:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;">
            <span style="font-family:'Press Start 2P',monospace;font-size:9px;color:var(--muted);">BST</span>
            <span id="bst-value" style="font-family:'Press Start 2P',monospace;font-size:13px;color:var(--gold);"></span>
          </div>
          <div style="margin-top:8px;padding-top:8px;border-top:1px solid var(--border);">
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <span style="font-family:'Press Start 2P',monospace;font-size:8px;color:var(--muted);">FANGRATE</span>
              <span style="font-size:12px;color:var(--text);">
                <span id="catchrate-value"></span><span id="catchrate-chance" style="color:var(--muted);margin-left:4px;"></span>
              </span>
            </div>
          </div>
        </div>

        <!-- Rechte Spalte -->
        <div style="flex:1;display:flex;flex-direction:column;gap:12px;min-width:0;">
          <!-- Effektivität -->
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
            <div id="eff-4x" class="eff-box" data-label="4× effektiv" style="--eff-color:#ef5350;"></div>
            <div id="eff-2x" class="eff-box" data-label="2× effektiv" style="--eff-color:#ff7043;"></div>
            <div id="eff-half" class="eff-box" data-label="½ effektiv" style="--eff-color:#66bb6a;"></div>
            <div id="eff-quarter" class="eff-box" data-label="¼ effektiv" style="--eff-color:#26a69a;"></div>
            <div id="eff-immune" class="eff-box" data-label="Immun (0×)" style="--eff-color:#7986cb;grid-column:1/-1;"></div>
          </div>
          <!-- Fähigkeiten -->
          <div style="background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:14px;">
            <div style="font-family:'Press Start 2P',monospace;font-size:9px;color:var(--muted);letter-spacing:1px;margin-bottom:10px;">FÄHIGKEITEN</div>
            <div id="pokeinfo-abilities" style="display:flex;flex-direction:column;gap:8px;"></div>
          </div>
        </div>
      </div>

      <!-- Attacken (volle Breite unten) — im Such-Modus sichtbar, im Gegner-Modus versteckt -->
      <div id="pi-learnset-box" style="background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:16px;margin-top:12px;">
        <div style="font-family:'Press Start 2P',monospace;font-size:9px;color:var(--muted);letter-spacing:1px;margin-bottom:14px;">ATTACKEN BEI LEVEL</div>
        <div style="display:flex;align-items:center;gap:14px;margin-bottom:16px;">
          <span style="font-family:'Press Start 2P',monospace;font-size:10px;color:var(--muted);">Lv.</span>
          <input type="range" id="level-slider" min="1" max="100" value="50"
            style="flex:1;accent-color:var(--accent);" oninput="syncLevelInput('slider')">
          <input type="number" id="level-input" min="1" max="100" value="50"
            style="font-family:'Press Start 2P',monospace;font-size:14px;color:var(--accent);width:52px;background:var(--surface2);border:1px solid var(--border);border-radius:4px;text-align:center;padding:2px 4px;-moz-appearance:textfield;"
            oninput="syncLevelInput('number')"
            onwheel="this.blur()">
        </div>
        <div id="pokeinfo-moves" style="display:flex;flex-direction:column;gap:8px;">
          <div style="color:var(--muted);font-size:13px;">Wähle ein Pokémon aus.</div>
        </div>
      </div>
      <!-- Aktuelles Moveset (sichtbar im Gegner-Modus) -->
      <div id="pi-actual-moves-box" style="display:none;background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:16px;margin-top:12px;">
        <div style="font-family:'Press Start 2P',monospace;font-size:9px;color:var(--dead);letter-spacing:1px;margin-bottom:10px;">⚔ AKTUELLES MOVESET</div>
        <div id="pi-actual-moves-list" style="display:flex;flex-direction:column;gap:7px;"></div>
      </div>
    </div>
  </div>
</div>

<!-- ══ ROUTEN ══ -->
<div id="tab-routen" class="tab">
  <p class="section-title">Routen-Übersicht</p>
  <div class="table-wrapper">
    <table class="route-table">
      <thead>
        <tr>
          <th>Route / Ort</th>
          <th>Typ</th>
          <th>Encounter-Methode</th>
          <th>Abgehakt</th>
          <th>Notiz</th>
        </tr>
      </thead>
      <tbody id="route-body"></tbody>
    </table>
  </div>
</div>

<!-- ══ GYM ══ -->
<div id="tab-gym" class="tab">
  <p class="section-title">Gym-Leader & Level Caps</p>
  <div class="gym-grid" id="gym-grid"></div>
</div>

<!-- Auswahlliste für alle Pokémon-Felder -->
<div class="poke-list" id="poke-drop" onmousedown="event.preventDefault()"></div>

<!-- Meldung bei fehlgeschlagenem Speichern -->
<div id="write-error" style="display:none;position:fixed;bottom:20px;left:50%;transform:translateX(-50%);background:var(--dead);color:#fff;padding:10px 18px;border-radius:6px;font-size:13px;font-weight:600;z-index:9500;"></div>

<!-- Lightbox für die Typen-Tabelle -->
<div id="img-lightbox" onclick="this.style.display='none'" style="display:none;position:fixed;inset:0;background:rgba(0,0,0,0.92);z-index:9000;align-items:center;justify-content:center;cursor:zoom-out;">
  <img src="img/typen.png" alt="Typen-Tabelle Gen 5" style="max-width:90vw;max-height:90vh;border-radius:8px;object-fit:contain;box-shadow:0 0 60px rgba(0,0,0,0.8);">
</div>

<!-- ══ RUN-ÜBERSICHT ══ -->
<div id="run-overview-modal" style="display:none;position:fixed;inset:0;background:rgba(0,0,0,0.8);z-index:5000;align-items:center;justify-content:center;">
  <div style="background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:28px;width:min(720px,94vw);max-height:85vh;overflow-y:auto;">
    <div style="display:flex;align-items:center;gap:14px;margin-bottom:16px;">
      <div style="font-family:'Press Start 2P',monospace;font-size:10px;color:var(--accent);letter-spacing:1px;white-space:nowrap;">Run Übersicht</div>
      <!-- Ordner-Leiste: rechts neben dem Titel, waagerecht scrollbar, Drop-Ziele -->
      <div id="folder-bar" style="display:flex;gap:6px;flex:1;overflow-x:auto;padding:2px 0;"></div>
      <button onclick="hideRunOverview()" style="background:none;border:none;color:var(--muted);cursor:pointer;font-size:20px;flex-shrink:0;">×</button>
    </div>
    <div id="folder-settings"></div>
    <div id="run-list" style="display:flex;flex-direction:column;gap:10px;margin-bottom:16px;"></div>
    <div style="display:flex;gap:8px;">
      <input id="new-run-name" type="text" placeholder="Run-Name (z.B. Schwarz 2 Run 1)" 
        maxlength="60"
        style="flex:1;background:var(--surface2);border:1px solid var(--border);color:var(--text);padding:8px 12px;border-radius:4px;font-family:'Exo 2',sans-serif;font-size:13px;"
        onkeydown="if(event.key==='Enter') createRun()">
      <button class="btn-primary" onclick="createRun()">+ Erstellen</button>
    </div>
  </div>
</div>

<!-- ══ MAP-ZUORDNUNGEN ══ -->
<div id="mapmap-modal" onclick="if(event.target===this)hideMapMappings()" style="display:none;position:fixed;inset:0;background:rgba(0,0,0,0.85);z-index:5800;align-items:center;justify-content:center;">
  <div style="background:var(--surface);border:1px solid var(--accent);border-radius:12px;padding:24px;width:min(540px,92vw);max-height:80vh;overflow-y:auto;">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
      <div style="font-family:'Press Start 2P',monospace;font-size:10px;color:var(--accent);letter-spacing:1px;">🗺 Map-Zuordnungen</div>
      <button onclick="hideMapMappings()" style="background:none;border:none;color:var(--muted);cursor:pointer;font-size:22px;">×</button>
    </div>
    <div id="mapmap-list" style="display:flex;flex-direction:column;gap:6px;"></div>
  </div>
</div>

<!-- ══ POKÉMON-DETAIL ══ -->
<div id="mon-detail-modal" onclick="if(event.target===this)hideMonDetail()" style="display:none;position:fixed;inset:0;background:rgba(0,0,0,0.85);z-index:6000;align-items:center;justify-content:center;cursor:zoom-out;">
  <div onclick="event.stopPropagation()" style="background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:24px;width:min(520px,92vw);max-height:88vh;overflow-y:auto;cursor:auto;">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
      <div style="font-family:'Press Start 2P',monospace;font-size:10px;color:var(--accent);letter-spacing:1px;" id="mon-detail-title"></div>
      <button onclick="hideMonDetail()" style="background:none;border:none;color:var(--muted);cursor:pointer;font-size:22px;line-height:1;padding:0 4px;">×</button>
    </div>
    <div id="mon-detail-body"></div>
  </div>
</div>

<!-- ══ VERBINDEN + ANMELDEN ══ -->
<div id="loading-overlay" style="position:fixed;inset:0;background:var(--bg);display:flex;flex-direction:column;align-items:center;justify-content:center;z-index:99999;gap:16px;">
  <div style="font-family:'Press Start 2P',monospace;font-size:10px;color:var(--accent);letter-spacing:2px;" id="loading-text">Verbinde...</div>
  <div style="width:40px;height:40px;border:3px solid var(--border);border-top-color:var(--accent);border-radius:50%;animation:spin 0.8s linear infinite;"></div>
</div>

<div id="password-screen" style="position:fixed;inset:0;background:var(--bg);display:flex;flex-direction:column;align-items:center;justify-content:center;z-index:100000;gap:20px;">
  <div style="font-family:'Press Start 2P',monospace;font-size:14px;color:var(--accent);text-shadow:0 0 20px rgba(79,195,247,0.5);letter-spacing:2px;" id="pw-title"></div>
  <div style="font-family:'Press Start 2P',monospace;font-size:8px;color:var(--muted);letter-spacing:1px;">Passwort eingeben</div>
  <div style="display:flex;flex-direction:column;gap:10px;align-items:center;">
    <input id="pw-input" type="password" placeholder="••••••••"
      style="background:var(--surface2);border:1px solid var(--border);color:var(--text);padding:10px 16px;border-radius:6px;font-family:'Exo 2',sans-serif;font-size:15px;text-align:center;outline:none;width:200px;"
      onkeydown="if(event.key==='Enter') checkPassword()">
    <div id="pw-error" style="font-size:11px;color:var(--dead);display:none;"></div>
    <button onclick="checkPassword()"
      style="background:var(--accent);border:none;color:var(--bg);padding:10px 28px;border-radius:6px;font-family:'Exo 2',sans-serif;font-size:13px;font-weight:700;text-transform:uppercase;letter-spacing:1px;cursor:pointer;">
      Einloggen
    </button>
  </div>
</div>
`);
document.getElementById('pw-title').textContent = SITE.title;
