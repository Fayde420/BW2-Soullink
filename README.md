# BW2-Soullink — Live-Tracker (Trio-Soullink)

Live-Anzeige eines **3-Spieler-Soullinks** in Pokémon Schwarz 2: Teams, PC-Box,
aktueller Gegner, Encounter, Items und TMs, Routen und Orden — direkt aus dem
laufenden Spiel.

**Live:** https://fayde420.github.io/BW2-Soullink/  (Passwort erforderlich)

![Trio-Soullink](img/screenshot.png)

## Schnellstart: Tracker-Starter

Ein Programm für alles — **kein Python nötig**:

**[⬇ BW2-Tracker-Starter.exe herunterladen](https://github.com/Fayde420/BW2-Soullink/releases/latest/download/BW2-Tracker-Starter.exe)**

**Linux (CachyOS/Arch):** [BW2-Tracker-Linux.tar.gz](https://github.com/Fayde420/BW2-Soullink/releases/latest/download/BW2-Tracker-Linux.tar.gz)
entpacken und darin `bash einrichten.sh` starten; alles Weitere steht in der
beiliegenden `LIESMICH.md`.

1. Beim ersten Start unter **Einstellungen** `EmuHawk.exe` und den Ordner mit
   deinen ROMs auswählen.
2. Unter **Spielen** Modus, **Ich bin** und ROM wählen, dann **Starten**. BizHawk
   öffnet sich mit dem Lua-Skript, die Übertragung läuft von selbst.
3. Werden alle drei Lämpchen grün, landen deine Daten auf der Website.

Windows warnt beim ersten Start, weil das Programm nicht signiert ist: *Weitere
Informationen → Trotzdem ausführen*.

Du brauchst außerdem **BizHawk** (melonDS-Core) und dein eigenes ROM der
**deutschen Schwarzen Edition 2**; beides ist hier nicht enthalten.

## Was automatisch passiert

- **Encounter:** Die erste wilde Begegnung einer Route wird eingetragen, auch wenn
  gerade niemand die Website offen hat. Dupes und der Tutorial-Kampf auf Route 19
  zählen nicht.
- **Fang und Tod:** Haben alle gefangen, entsteht der Soullink. Geht eines K.o., gelten
  alle Partner als tot; wessen Pokémon es war, zählt oben mit.
- **Tode zählen erst mit Pokébällen:** Solange noch nie welche im Beutel waren, darf
  ein Pokémon K.o. gehen, zum Beispiel im ersten Rivalenkampf.
- **Orden** und Routen werden abgehakt.

Alles lässt sich von Hand korrigieren. An welchem Ort du bist, weiß die Website aus
dem Spiel; zählt eine Map als falsche Route, hilft der Knopf **Map-Zuordnungen**.

## ROMs erzeugen: Batch-Randomizer

**[⬇ BW2-Batch-Randomizer.exe herunterladen](https://github.com/Fayde420/BW2-Soullink/releases/latest/download/BW2-Batch-Randomizer.exe)**

Macht aus deiner ROM auf einen Schlag beliebig viele zufällige, fertig benannt als
`Run 1 [a3f9].nds`, `Run 2 [k7m2].nds` … Du brauchst dafür
[Java](https://adoptium.net/), `PokeRandoZX.jar` aus dem
[Universal Pokémon Randomizer ZX](https://github.com/Ajarmar/universal-pokemon-randomizer-zx/releases)
und eine Einstellungsdatei `.rnqs`, die du dort einmal speicherst. Den Haken bei
*Log-Dateien speichern* anlassen, daraus liest der Tracker die Starter.

## Starter vergleichen

Die drei Starter liegen im Reiter **Pokémon** verdeckt in ihren Bällen, in derselben
Reihenfolge wie im Spiel. Ein Klick deckt einen auf und zeigt Typen, Schwächen,
Basiswerte, Fähigkeit und Attacken nebeneinander; die Endentwicklung hat einen eigenen
Knopf. Aufgedeckt wird nur im eigenen Browser. Dafür muss die Logdatei des Randomizers
neben der ROM liegen. Wesen und DVs stehen erst fest, wenn du das Pokémon hast.

## Items und TMs

Der Reiter **Items** zeigt je Spieler, wo welche TM und welches Item liegt, was
davon schon eingesammelt ist, was im Beutel steckt und was am aktuellen Ort noch
herumliegt. Ein Klick auf eine TM zeigt, wer aus Team und Box sie lernen kann.

Die Fundorte liest der Tracker-Starter beim Start aus **deiner** ROM — der
Randomizer verteilt die Items ja in jeder anders. Wer nichts verraten haben will,
setzt den Haken bei *Fundorte verbergen*; das gilt nur im eigenen Browser. Ob ein
Geschenk schon abgeholt ist, verrät das Spiel nicht. Welche Attacke in welcher TM
steckt, darf der Randomizer nicht verändern, sonst stimmen die Namen nicht.

**Runs:** Ein Klick in der Run-Übersicht zeigt einen Run nur an. Erst
**Aktivieren** legt fest, in welchen Run die Tracker aller Spieler schreiben.

## Sonderbonbon-Cheat

Das Lua-Skript hält immer Sonderbonbons in der Medizin-Tasche bereit, damit man
nicht leveln muss. Sie bekommen einen eigenen Platz, andere Items bleiben
unberührt. Ohne Cheat spielen: im Tracker-Starter unter *Einstellungen* den Haken
entfernen oder in `live_team.lua` `CHEAT_RARE_CANDY` auf `false` setzen.

## Ohne den Tracker-Starter

Dafür brauchst du zusätzlich **Python 3**.

1. Den Ordner **`tracker/`** herunterladen (alle Dateien zusammen lassen).
2. In BizHawk das ROM laden, dann **Tools → Lua Console** → `live_team.lua`.
   Die Konsole zeigt `state.json → <Ordner>`. Steht dort nicht dein
   `tracker`-Ordner, einmalig festlegen und BizHawk neu starten:
   ```cmd
   setx AUTOTRACKER_DIR "C:\Pfad\zum\tracker"
   ```
3. Bridge starten: `start_spieler1.bat`, `start_spieler2.bat` oder
   `start_spieler3.bat` (die alten `start_linus.bat` usw. gehen weiter).
   Für die Item-Fundorte in der `.bat` hinter dem Python-Aufruf
   `--rom "C:\Pfad\zur\ROM.nds"` ergänzen.
4. Website öffnen — die Daten erscheinen live.

Wer welcher Spieler ist, stellst du auf der Website ein: Run-Übersicht → Ordner →
Spielernamen, oder mit einem Klick auf den Namen oben rechts.

## Hinweise

- Inoffizielles Fanprojekt, nicht verbunden mit Nintendo, Game Freak oder The
  Pokémon Company. Daten und Bilder: [PokéAPI](https://pokeapi.co/).
