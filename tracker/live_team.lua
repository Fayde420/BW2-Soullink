-- ═══════════════════════════════════════════════════════════
--  Live-AutoTracker für Pokémon Schwarz 2 (DE)
--  Liest das Team + Map-ID einmal pro Sekunde und schreibt
--  alles in eine JSON-Datei. Die Python-Brücke schickt sie
--  dann an Firebase.
-- ═══════════════════════════════════════════════════════════

-- Memory-Domain wird erst gesetzt sobald eine ROM geladen ist
-- (sonst crasht NullHawk-Core mit "does not implement memory domains").
-- Siehe ensureDomain() unten – die Hauptschleife wartet bis ROM da ist.
local _domainReady = false
local function ensureDomain()
  if _domainReady then return true end
  local sys = nil
  pcall(function() sys = emu.getsystemid() end)
  if not sys or sys == "NULL" or sys == "" then return false end
  local ok = pcall(memory.usememorydomain, "Main RAM")
  if ok then
    _domainReady = true
    print(string.format("[AutoTracker] ROM erkannt: %s — Main RAM verbunden.", sys))
  end
  return ok
end

local PARTY_BASE   = 0x21E32C
local MON_SIZE     = 220
local PCBOX_BASE   = 0x205924
local BOX_MON_SIZE = 136
local BOX_COUNT    = 24
local BOX_SLOTS    = 30
-- ★ KANONISCHE MAP-ID  (wie IronMon-Tracker es macht) ★
-- parent + child Map-Header (u16). Outdoor: parent == child.
-- Indoor (Gebäude in Stadt): child ist spezifischer.
-- DE-Offset = US - 0x100 (gleich wie Party-Block).
local MAP_HEADER_PARENT = 0x246748   -- US: 0x246848
local MAP_HEADER_CHILD  = 0x246760   -- US: 0x246860
local ENEMY_BASE      = 0x0258774   -- Gegner-Team (Wild + Trainer), 6 Slots à 220 B
local ENEMY_SLOTS     = 6
local BADGE_ADDR      = 0x226628    -- Orden-Bitfeld (u8) — identifiziert via find_badges.lua
                                    -- 0 → 1 (1. Orden) → 3 (2. Orden) → 7 (3.) → 15 (4.) → ...
                                    -- Wird als state.badges (Bit N = Orden N+1) gesendet

-- ── Sonderbonbon-Cheat (Standard: AN) ──
-- Haelt immer Sonderbonbons in der Medizin-Tasche bereit, damit man nicht
-- leveln muss. Sie bekommen einen eigenen Platz: Liegen schon welche in der
-- Tasche, wird dort aufgefuellt, sonst kommen sie auf den ersten freien Platz.
-- Andere Items bleiben unberuehrt.
-- Ausschalten: Haken im BW2-Tracker-Starter entfernen (Erweitert ...) — oder
-- hier auf false setzen, wenn du ohne das Programm spielst.
local CHEAT_RARE_CANDY    = os.getenv("BW2_RARE_CANDY") ~= "0"
local CHEAT_QTY           = 65535
local CHEAT_ID            = 50          -- Item-ID 50 = Sonderbonbon (Gen 5)
local CHEAT_SAVE_PTR_ADDR = 0x000024    -- hier liegt der Save-Pointer in Main RAM
-- Medizin-Tasche: 48 Plaetze zu je u16 Item-ID + u16 Anzahl.
-- Offset = 0x920 (Kopf) + 0x18400 (Beutel) + 0x7D8 (Medizin), Aufbau laut PKHeX.
local MEDICINE_OFFSET     = 0x0194F8
local MEDICINE_SLOTS      = 48
-- Was in der Medizin-Tasche liegen darf (Item-IDs in Schwarz 2 / Weiss 2)
local function isMedicine(id)
  return (id >= 17 and id <= 54) or id == 134 or id == 504 or (id >= 565 and id <= 571) or id == 591
end
-- HP wird jetzt direkt aus dem verschlüsselten Party-Stats-Block
-- gelesen (siehe decryptPartyStats unten). Keine externen Adressen
-- mehr nötig.
-- ── Wohin wird state.json geschrieben? ──
-- Reihenfolge:
--   1. Umgebungsvariable AUTOTRACKER_DIR (falls gesetzt — gewinnt immer;
--      setzen per CMD: setx AUTOTRACKER_DIR "C:\Pfad\zum\tracker",
--      danach CMD + BizHawk neu starten)
--   2. Ordner des Skripts selbst — aber NUR wenn BizHawk einen ABSOLUTEN
--      Pfad meldet (beim Laden über den Datei-Dialog der Normalfall).
--      Lua + Bridge liegen im selben tracker-Ordner -> passt automatisch,
--      setx ist dann unnötig.
--   3. Notnagel: das aktuelle Verzeichnis. Meldet BizHawk den Skript-Pfad nur
--      RELATIV (z.B. "./live_team.lua"), hilft nur Variante 1.
-- Die Konsole zeigt beim Start, wohin geschrieben wird — im Zweifel prüfen!
local function _scriptDir()
  local src = debug.getinfo(1, 'S').source
  if src:sub(1,1) == '@' then src = src:sub(2) end
  local dir = src:match("(.+)[/\\][^/\\]+$")
  if not dir then return nil end
  -- absolut? (Windows "C:\..." / "C:/..." oder Unix "/...")
  if dir:match("^%a:[/\\]") or dir:sub(1,1) == "/" then return dir end
  return nil
end
local OUTPUT_DIR = os.getenv("AUTOTRACKER_DIR")
                or _scriptDir()
                or "."
local OUTPUT_FILE = OUTPUT_DIR .. "/state.json"
print("[AutoTracker] state.json → " .. OUTPUT_FILE)

local A_POS = {[0]=0,0,0,0,0,0, 1,1,2,3,2,3, 1,1,2,3,2,3, 1,1,2,3,2,3}
local B_POS = {[0]=1,1,2,3,2,3, 0,0,0,0,0,0, 2,3,1,1,3,2, 2,3,1,1,3,2}
local C_POS = {[0]=2,3,1,1,3,2, 2,3,1,1,3,2, 0,0,0,0,0,0, 3,2,3,2,1,1}

-- Wachstumsgruppen: mf=MedFast (Standard), ms=MedSlow, s=Slow, f=Fast,
-- er=Erratic, fl=Fluctuating. Gebraucht fuer das Level von Box-Pokemon — dort
-- steht nur die Erfahrung.
-- GROWTH-ANFANG (erzeugt von tools/pokedata/build.py)
local GROWTH = setmetatable({}, { __index = function() return "mf" end })
for rate, list in pairs({
  ms = [[1-9 16-18 29-34 43-45 60-71 74-76 92-94 151-160 179-182 186-189 191-192 198
    207 213 215 251-260 270-277 293-295 302 315 328-332 352 359 363-365 387-398
    401-407 415-416 430 441 447-448 461 472 492 495-503 506-508 519-521 524-526
    532-537 540-545 551-555 570-571 574-579 599-601 607-609 619-620]],
  s = [[58-59 72-73 90-91 102-103 111-112 120-121 127-131 142-150 170-171 214 220-221
    226-229 234 241 243-250 280-282 287-289 304-306 309-310 318-319 357 369
    371-386 443-446 449-452 455 458-460 464 473 475 480-491 493-494 582-584
    602-604 610-612 627-630 633-649]],
  f = [[35-36 39-40 113 165-168 173-176 183-184 190 200 209-210 222 225 235 242 298
    300-301 303 325-327 337-338 353-356 358 370 424 429 431-433 440 468 477
    517-518 531 572-573 594]],
  er = [[290-292 313 333-335 345-350 366-368 408-411 456-457]],
  fl = [[285-286 296-297 314 316-317 320-321 336 341-342 425-426]],
}) do
  for a, b in list:gmatch("(%d+)%-?(%d*)") do
    for id = tonumber(a), tonumber(b ~= "" and b or a) do GROWTH[id] = rate end
  end
end
-- GROWTH-ENDE

-- Erfahrung, ab der Level L erreicht ist (ganzzahlig wie im Spiel).
local function expForLevel(rate, L)
  if L <= 1 then return 0 end
  local c = L * L * L
  if rate == "ms" then return (6 * c) // 5 - 15 * L * L + 100 * L - 140 end
  if rate == "f"  then return (4 * c) // 5 end
  if rate == "s"  then return (5 * c) // 4 end
  if rate == "er" then
    if L <= 50 then return c * (100 - L) // 50 end
    if L <= 68 then return c * (150 - L) // 100 end
    if L <= 98 then return c * ((1911 - 10 * L) // 3) // 500 end
    return c * (160 - L) // 100
  end
  if rate == "fl" then
    if L <= 15 then return c * ((L + 1) // 3 + 24) // 50 end
    if L <= 36 then return c * (L + 14) // 50 end
    return c * (L // 2 + 32) // 50
  end
  return c
end

local function levelFromExp(species, exp)
  local rate = GROWTH[species]
  for L = 1, 99 do
    if expForLevel(rate, L + 1) > exp then return L end
  end
  return 100
end

local function mult32(a, b)
  local al, bl = a % 0x10000, b % 0x10000
  local ah = math.floor(a / 0x10000) % 0x10000
  local bh = math.floor(b / 0x10000) % 0x10000
  return (((ah * bl + al * bh) % 0x10000) * 0x10000 + al * bl) % 0x100000000
end

-- Ein Zeichen des Spitznamens (UTF-16 im Spiel, mit eigenen Plaetzen fuer ♂/♀)
local function nickChar(ch)
  if ch == 0x246D then return "♂" elseif ch == 0x246E then return "♀" end
  if ch >= 32 and ch < 128 then return string.char(ch) end
  if ch > 160 and (ch < 0xD800 or ch > 0xF8FF) and utf8 then return utf8.char(ch) end
  return "?"
end

-- Generischer Decoder für eine beliebige Pokémon-Adresse
local function decryptAt(base)
  local pid = memory.read_u32_le(base)
  if pid == 0 then return nil end
  local checksum = memory.read_u16_le(base + 6)
  if checksum == 0 then return nil end
  local seed, sum = checksum, 0
  local words = {}
  for i = 0, 63 do
    seed = (mult32(seed, 0x41C64E6D) + 0x6073) % 0x100000000
    local key = math.floor(seed / 0x10000) % 0x10000
    words[i] = memory.read_u16_le(base + 8 + i * 2) ~ key
    sum = (sum + words[i]) % 0x10000
  end
  if sum ~= checksum then return nil end

  local shift = ((pid & 0x3E000) >> 13) % 24
  local bA, bB, bC = A_POS[shift], B_POS[shift], C_POS[shift]

  local species = words[bA*16]
  if species < 1 or species > 700 then return nil end
  local item    = words[bA*16 + 1]
  local otTid   = words[bA*16 + 2]   -- OT Trainer-ID
  local otSid   = words[bA*16 + 3]   -- OT Secret-ID
  local exp     = words[bA*16 + 4] + words[bA*16 + 5] * 0x10000
  local ability = (words[bA*16 + 6] >> 8) & 0xFF

  local moves = {
    words[bB*16], words[bB*16 + 1],
    words[bB*16 + 2], words[bB*16 + 3],
  }

  local nick = ""
  for i = 0, 10 do
    local ch = words[bC*16 + i]
    if ch == 0xFFFF or ch == 0 then break end
    nick = nick .. nickChar(ch)
  end

  return {
    pid = pid,
    species = species, item = item, exp = exp, ability = ability,
    otTid = otTid, otSid = otSid,
    moves = moves, nick = nick, level = levelFromExp(species, exp),
  }
end

-- Entschlüsselt den Party-Stats-Block (+0x88..+0xDB, 84 Bytes / 42 u16-Wörter).
-- Verwendet PID als Initial-Seed (NICHT Checksum) und dieselbe LCRNG.
-- Liefert Level + curHP + maxHP zurück.
local function decryptPartyStats(base, pid)
  local seed = pid
  local words = {}
  for i = 0, 41 do
    seed = (mult32(seed, 0x41C64E6D) + 0x6073) % 0x100000000
    local key = math.floor(seed / 0x10000) % 0x10000
    words[i] = memory.read_u16_le(base + 0x88 + i * 2) ~ key
  end
  return {
    statusCond = words[0] + words[1] * 0x10000,
    level      = words[2] & 0xFF,
    curHP      = words[3],
    maxHP      = words[4],
  }
end

-- Vollständiger Decode: Hauptblock + Party-Stats (Level/curHP/maxHP/Status).
-- Funktioniert für Party- UND Gegner-Strukturen (gleiches 220-Byte-Layout).
local function decryptFull(base)
  local m = decryptAt(base)
  if not m then return nil end
  local ps = decryptPartyStats(base, m.pid)
  -- Validieren: nur wenn Level + maxHP plausibel sind, ersetzen
  if ps.level >= 1 and ps.level <= 100 and ps.maxHP >= 1 and ps.maxHP <= 999 then
    m.level  = ps.level         -- echtes Level statt EXP-Schätzung
    m.curHP  = ps.curHP
    m.maxHP  = ps.maxHP
    m.status = ps.statusCond
  end
  return m
end

local function decryptMon(slot)
  return decryptFull(PARTY_BASE + slot * MON_SIZE)
end

-- PC-Box komplett auslesen (24 × 30 = 720 Slots, kleinster Aufwand:
-- erst PID prüfen, nur bei nichtleer entschlüsseln)
local function readPcBox()
  local box = {}
  for b = 0, BOX_COUNT - 1 do
    for s = 0, BOX_SLOTS - 1 do
      local addr = PCBOX_BASE + (b * BOX_SLOTS + s) * BOX_MON_SIZE
      if memory.read_u32_le(addr) ~= 0 then
        local m = decryptAt(addr)
        if m then
          m.box  = b + 1
          m.slot = s + 1
          box[#box + 1] = m
        end
      end
    end
  end
  return box
end

-- ── Minimaler JSON-Serializer ──
local function jsonEscape(s)
  return (s:gsub("\\", "\\\\"):gsub('"', '\\"'))
end

local function toJson(v)
  local t = type(v)
  if t == "number"  then return tostring(v) end
  if t == "string"  then return '"' .. jsonEscape(v) .. '"' end
  if t == "boolean" then return v and "true" or "false" end
  if t == "nil"     then return "null" end
  if t == "table" then
    if #v > 0 or next(v) == nil then
      local parts = {}
      for _, x in ipairs(v) do parts[#parts + 1] = toJson(x) end
      return "[" .. table.concat(parts, ",") .. "]"
    else
      local parts = {}
      for k, x in pairs(v) do
        parts[#parts + 1] = '"' .. tostring(k) .. '":' .. toJson(x)
      end
      return "{" .. table.concat(parts, ",") .. "}"
    end
  end
  return "null"
end

local lastTeamCount   = 0
local lastHPSrc       = nil
local lastBoxCount    = 0
local lastEnemyCount  = 0
local lastBattleType  = nil
local lastWriteOk     = false

local function readEnemyTeam()
  local t = {}
  for slot = 0, ENEMY_SLOTS - 1 do
    local m = decryptFull(ENEMY_BASE + slot * MON_SIZE)
    if m then
      m.slot = slot + 1
      t[#t + 1] = m
    end
  end
  return t
end

-- ── Aktiver Gegner: PID der vorne stehenden Position ──
-- Feld `enemyBattleMonPID` (Konzept aus dem NDS-Ironmon-Tracker, Brian0255):
-- eine FESTE Adresse in Gen 5, die die PID des gerade vorne stehenden Gegners
-- hält und bei Wechsel/Faint mitzieht.
-- DE-Schwarz2-Adresse via Live-Diagnose eindeutig ermittelt: 0x2967D4 (sprang
-- beim Gegner-Wechsel exakt auf das reingewechselte Mon; die naive US-0x100-
-- Rechnung 0x296830 traf dagegen den Lead/Slot 1 und blieb stehen).
--
-- Exakt gelesen, KEIN Fenster-Scan und KEIN Adress-Cache: ein Fenster/Cache
-- klammert sich sonst an die Lead-Adresse (Slot 1) und folgt dem Wechsel nie
-- (genau der frühere Bug). Gegen die Trupp-PIDs validiert (32-bit → keine
-- Fehltreffer). Kein Treffer (z.B. Kampf-Intro, bevor die Position gefüllt ist)
-- -> nil -> Fallback Slot 1 (= der Lead, dann ohnehin korrekt).
local ENEMY_ACTIVE_PID_DE = 0x2967D4   -- DE Schwarz 2, per Diagnose bestätigt

local function activeEnemyPid(et)
  local pid = memory.read_u32_le(ENEMY_ACTIVE_PID_DE)
  if pid == 0 then return nil end
  for _, m in ipairs(et) do
    if m.pid == pid then return pid end
  end
  return nil
end

-- ── Caches (FrameCounter-Muster, vgl. NDS-Ironmon-Tracker) ──
-- Teure RAM-Reads/Decrypts laufen NICHT jeden Frame, sondern gedrosselt.
-- Der Draw-Pfad und writeState nutzen NUR diese gecachten Werte — so bleibt
-- die Pro-Frame-Last minimal und der Emulator-Speed-Up wird nicht limitiert.
local cTeam        = {}
local cBox         = {}
local cEnemyTeam   = {}
local cEnemy       = nil
local cBattleType  = nil
local cHP          = {}     -- slot(0..2) -> Mon-Tabelle fürs HP-HUD

-- Party (6 Slots) lesen + HP der ersten 3 fürs HUD cachen
local function refreshTeam()
  local team, hp = {}, {}
  for slot = 0, 5 do
    local m = decryptMon(slot)
    if m then
      team[#team + 1] = m
      if slot <= 2 and m.curHP then hp[slot] = m end
    end
  end
  cTeam, cHP = team, hp
  lastTeamCount = #team
end

-- Gegner-Team lesen + Kampf-Typ ableiten
local function refreshEnemy()
  -- Kampf-Erkennung über ENEMY_BASE (das Gegner-Team) — dieselbe zuverlässige
  -- Adressierung wie Party/Map; wird vom Spiel nach Kampfende geleert
  -- (live verifiziert).
  local et = readEnemyTeam()
  if #et == 0 then
    -- Kein gültig dekodierbares Gegner-Mon -> kein Kampf.
    cEnemyTeam, cEnemy = {}, nil
    cBattleType, lastBattleType = nil, nil
    lastEnemyCount = 0
    return
  end
  cEnemyTeam = et
  -- Aktiver Gegner: PID der vorne stehenden Position -> passenden ENEMY_BASE-
  -- Slot liefern (folgt Wechsel/Faint). Kein Treffer -> Slot 1 als Fallback.
  cEnemy = et[1]
  local apid = activeEnemyPid(et)
  if apid then
    for _, m in ipairs(et) do
      if m.pid == apid then cEnemy = m; break end
    end
  end
  -- Kampf-Typ über OT-IDs statt Slot-Anzahl: BW2 hat Doppel-WILD-Kämpfe
  -- (dunkles Gras) mit 2 Gegnern. Wilde haben OT-ID 0 (wird erst beim Fang
  -- gesetzt); Trainer-Mons tragen die ID ihres Trainers. Sicherheitsnetz:
  -- OT-ID == eigene Spieler-TID zählt ebenfalls als wild.
  local playerTid = (cTeam[1] and cTeam[1].otTid) or nil
  local bt = "wild"
  for _, m in ipairs(et) do
    local ot = m.otTid or 0
    if ot ~= 0 and ot ~= playerTid then bt = "trainer"; break end
  end
  cBattleType    = bt
  lastEnemyCount = #et
  lastBattleType = bt
end

-- PC-Box (720 Slots) — teuerster Scan, läuft deshalb am seltensten
local function refreshBox()
  cBox = readPcBox()
  lastBoxCount = #cBox
end

local function writeState()
  -- Baut den State NUR aus den gecachten Werten (kein Decrypt im Schreibpfad).
  local childMap  = memory.read_u16_le(MAP_HEADER_CHILD)
  local parentMap = memory.read_u16_le(MAP_HEADER_PARENT)
  local state = {
    -- Kanonische Map-ID: child bevorzugt (genauer), parent als Fallback
    mapHeader       = (childMap > 0) and childMap or parentMap,
    mapHeaderChild  = childMap,
    mapHeaderParent = parentMap,
    team        = cTeam,
    box         = cBox,
    enemy       = cEnemy,
    enemyTeam   = cEnemyTeam,
    battleType  = cBattleType,
    -- Ohne Team ist kein Spielstand geladen; dann steht hier nur Muell.
    badges      = #cTeam > 0 and memory.read_u8(BADGE_ADDR) or nil,
    teamCount   = #cTeam,
    boxCount    = #cBox,
    updatedAt   = os.time() * 1000,
  }
  local f = io.open(OUTPUT_FILE, "w")
  if f then
    f:write(toJson(state))
    f:close()
    lastWriteOk = true
  else
    lastWriteOk = false
  end
end

-- ── Cheat: Sonderbonbons bereithalten ──
local function applyRareCandyCheat()
  if not CHEAT_RARE_CANDY or #cTeam == 0 then return end   -- erst mit geladenem Spielstand
  local base = memory.read_u32_le(CHEAT_SAVE_PTR_ADDR)
  if not base or base < 0x02000000 then return end
  local pocket = base - 0x02000000 + MEDICINE_OFFSET
  if pocket + MEDICINE_SLOTS * 4 > 0x400000 then return end

  local own, free
  for i = 0, MEDICINE_SLOTS - 1 do
    local addr = pocket + i * 4
    local id = memory.read_u16_le(addr)
    if id == CHEAT_ID then own = own or addr
    elseif id == 0 then free = free or addr
    -- Etwas anderes als Medizin: dann ist das gerade nicht die Tasche. Finger weg.
    elseif not isMedicine(id) then return end
  end
  local addr, value = own or free, CHEAT_QTY * 0x10000 + CHEAT_ID
  if addr and memory.read_u32_le(addr) ~= value then memory.write_u32_le(addr, value) end
end

-- ── Hauptschleife ──
local frame = 0
while true do
  if not ensureDomain() then
    -- Noch keine ROM geladen → warten, keine Memory-Reads versuchen
    gui.text(8, 8, "AutoTracker: warte auf ROM-Load...")
    emu.frameadvance()
  else
    frame = frame + 1

    -- Teure Reads gedrosselt (FrameCounter-Muster), Phasen versetzt damit
    -- nicht mehrere schwere Reads im selben Frame zusammenfallen:
    if frame % 20  ==  2 then refreshTeam()  end   -- Party + HP-HUD  (~3×/s)
    if frame % 20  == 12 then refreshEnemy() end   -- Gegner-Team     (~3×/s)
    if frame % 20  ==  7 then applyRareCandyCheat() end
    if frame % 300 ==  5 then refreshBox()   end   -- PC-Box (teuer)  (~1/5s)
    if frame % 60  == 20 then writeState()   end   -- Datei schreiben (~1/s)

    -- Anzeige bewusst minimal: nur der Aktiv-Status (Details stehen auf der
    -- Website; Map/Team/Kampf-Infos hier waren nur Debug-Hilfe).
    gui.text(8, 8, "AutoTracker " .. (lastWriteOk and "AKTIV" or "(...)"))

    emu.frameadvance()
  end
end
