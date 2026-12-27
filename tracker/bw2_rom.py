"""
BW2 AutoTracker — liest aus der ROM, wo welches Item liegt

Der Randomizer mischt die Items, darum hilft keine Liste aus dem Netz: Was wo
liegt, steht nur in der eigenen ROM. Gelesen werden Item-Bälle, versteckte
Items, Geschenke von Personen und die Läden. Die ROM wird nur gelesen.

    python bw2_rom.py "Pfad/zur/ROM.nds"        zeigt die Liste an

Ergebnis von read_items():
  entries   [(Item, Zone, Art, Merker), ...]   Art: b Ball, h versteckt, g Geschenk, s Laden
            Merker = Nummer des Bits, das beim Einsammeln angeht (0 = keins)
  all_vm    True, wenn laut ROM jedes Pokémon alle VMs lernen kann

Die Zone ist dieselbe Nummer wie "mapHeader"; ihren Namen kennt die Website
(gamedata.js, ZONES). Nur Python-Standardbibliothek.
"""
from __future__ import annotations

import re
import struct
import sys
from pathlib import Path

ZONES, SCRIPTS, OBJECTS = "a/0/1/2", "a/0/5/6", "a/1/2/6"   # Karten, Skripte, Personen/Dinge
SHOPS, SPECIES = "a/2/8/2", "a/0/1/6"
ZONE_SIZE = 48
BALLS, HIDDEN = 1240, 1241                                   # Skriptdateien der Item-Fundorte
LAST_ITEM = 638

# Welcher Laden wo steht: Nummer in SHOPS -> Zone. 0-5 ist das normale Sortiment,
# das es überall gibt; das lässt die Liste weg.
SHOP_ZONES = {6: 397, 7: 6, 8: 16, 9: 28, 10: 62, 11: 96, 12: 107, 13: 113, 14: 120, 15: 602, 16: 145,
              17: 406, 18: 412, 19: 1, 20: 20, 21: 96, 22: 96, 23: 350, 24: 350, 25: 350, 26: 350,
              27: 435, 28: 454, 29: 472, 30: 443, 31: 460}


def u16(data: bytes, at: int) -> int:
    return struct.unpack_from("<H", data, at)[0]


def u32(data: bytes, at: int) -> int:
    return struct.unpack_from("<I", data, at)[0]


class Rom:
    """Dateisystem einer NDS-ROM, dazu die Archive (NARC) darin."""

    GAMES, GAME_NAME = ("IRE", "IRD"), "Schwarz 2 / Weiß 2"      # Kennung im Kopf der ROM

    def __init__(self, path: Path):
        self.file = open(path, "rb")
        head = self.head = self._read(0, 0x200)
        self.code = head[12:16].decode("ascii", "replace")
        if not self.code.startswith(self.GAMES):
            self.file.close()
            raise ValueError(f"keine ROM von {self.GAME_NAME}")
        self.fat = self._read(u32(head, 0x48), u32(head, 0x4C))
        self.names: dict[str, int] = {}
        self._folder(self._read(u32(head, 0x40), u32(head, 0x44)), 0, "")

    def _read(self, at: int, size: int) -> bytes:
        self.file.seek(at)
        return self.file.read(size)

    def _folder(self, table: bytes, index: int, prefix: str) -> None:
        at, number = u32(table, index * 8), u16(table, index * 8 + 4)
        while table[at]:
            size, is_folder = table[at] & 127, table[at] & 128
            name = prefix + table[at + 1:at + 1 + size].decode("ascii", "replace")
            at += 1 + size
            if is_folder:
                self._folder(table, u16(table, at) & 0xFFF, name + "/")
                at += 2
            else:
                self.names[name] = number
                number += 1

    def data(self, name: str) -> bytes:
        start, end = struct.unpack_from("<II", self.fat, self.names[name] * 8)
        return self._read(start, end - start)

    def archive(self, name: str) -> list[bytes]:
        data = self.data(name)
        at, count = 16, u32(data, 24)
        files = [struct.unpack_from("<II", data, 28 + 8 * i) for i in range(count)]
        at += u32(data, at + 4)                  # Dateitabelle
        at += u32(data, at + 4) + 8              # Namenstabelle
        return [data[at + a:at + b] for a, b in files]

    def close(self) -> None:
        self.file.close()


def _script_items(data: bytes, pattern: bytes) -> dict[int, re.Match]:
    """Nummer des Skripts -> Fund. Vorn in der Datei steht je Skript, wo es anfängt."""
    out, at, first = {}, 0, len(data)
    while at + 4 <= first and u16(data, at) != 0xFD13:
        start = at + 4 + u32(data, at)
        first = min(first, start)
        found = re.compile(pattern, re.S).match(data, start)
        if found:
            out[at // 4] = found
        at += 4
    return out


# Befehle im Skript: 2A 00 = Variable setzen, 1C 00 = Unterprogramm rufen
BALL = rb"\x2e\x00\x28\x00\x0c\x80(..)|\x28\x00\x0c\x80(..)"
SECRET = rb"(?:\x2e\x00)?\x2a\x00\x00\x80(..)\x2a\x00\x01\x80..\x2a\x00\x02\x80(..)"
GIFT = rb"\x2a\x00\x00\x80(..)\x2a\x00\x01\x80.\x00(?:\x1c\x00\xf5\x0a|\x2a\x00\x02\x80..\x2a\x00\x03\x80)"


def read_items(path: Path) -> dict:
    rom = Rom(Path(path))
    try:
        zones, scripts, objects = rom.archive(ZONES)[0], rom.archive(SCRIPTS), rom.archive(OBJECTS)
        shops, species = rom.archive(SHOPS), rom.archive(SPECIES)
    finally:
        rom.close()
    balls = {n: u16(m[1] or m[2], 0) for n, m in _script_items(scripts[BALLS], BALL).items()}
    hidden = {n: (u16(m[1], 0), u16(m[2], 0)) for n, m in _script_items(scripts[HIDDEN], SECRET).items()}

    entries, seen_objects, seen_scripts = [], set(), set()

    def add(item: int, zone: int, kind: str, flag: int = 0) -> None:
        if 0 < item <= LAST_ITEM:
            entries.append((item, zone, kind, flag))

    for zone in range(len(zones) // ZONE_SIZE):
        head = zones[zone * ZONE_SIZE:(zone + 1) * ZONE_SIZE]
        number = u16(head, 0x16)
        if number not in seen_objects and number < len(objects):
            seen_objects.add(number)
            data = objects[number]
            things, people = data[4], data[5]
            for at in range(8, 8 + things * 20, 20):
                found = hidden.get(u16(data, at) - 8000)
                if found:
                    add(found[0], zone, "h", found[1])
            for at in range(8 + things * 20, 8 + things * 20 + people * 36, 36):
                script = u16(data, at + 10) - 7000
                if 0 <= script < 1000 and script in balls:
                    add(balls[script], zone, "b", u16(data, at + 8))
        number = u16(head, 6)
        if number not in seen_scripts and number < len(scripts) and number not in (BALLS, HIDDEN):
            seen_scripts.add(number)
            for item in dict.fromkeys(u16(m[1], 0) for m in re.finditer(GIFT, scripts[number], re.S)):
                add(item, zone, "g")
    for shop, zone in SHOP_ZONES.items():
        data = shops[shop] if shop < len(shops) else b""
        for at in range(0, len(data) - 1, 2):
            add(u16(data, at), zone, "s")

    # Lernbare TMs/VMs: 101 Bits ab 0x28, die letzten sechs sind die VMs
    vm = 0b111111 << 95
    all_vm = all(int.from_bytes(species[i][0x28:0x35], "little") & vm == vm for i in range(1, 650))
    return {"entries": tidy(entries), "all_vm": all_vm}


def tidy(entries: list) -> list:
    """Doppelte weg, feste Reihenfolge."""
    # Was einen Merker hat, zuerst: nur dafür gibt es "schon eingesammelt". An
    # Kartengrenzen steht derselbe Ball in beiden Karten; der Merker verrät es.
    unique = {(flag or (item, zone, kind)): (item, zone, kind, flag)
              for item, zone, kind, flag in sorted(set(entries), reverse=True)}
    return sorted(unique.values(), key=lambda e: (not e[3], e[3], e[1], e[0], e[2]))


def pack(entries: list) -> str:
    """Für die Datenbank: "Item.Zone+Art,..." (rund 6 KB)."""
    return ",".join(f"{item}.{zone}{kind}" for item, zone, kind, _ in entries)


def collected(entries: list, flags: bytes) -> str:
    """Je Eintrag mit Merker ein Bit, vier je Zeichen (hex), kleinstes zuerst."""
    bits = [flags[f // 8] >> f % 8 & 1 for *_, f in entries if f]
    return "".join("%x" % sum(b << i for i, b in enumerate(bits[k:k + 4])) for k in range(0, len(bits), 4))


if __name__ == "__main__":
    result = read_items(Path(sys.argv[1]))
    for entry in result["entries"]:
        print("Item %3d  Zone %3d  %s  Merker %d" % entry)
    print(len(result["entries"]), "Einträge, alle VMs lernbar:", result["all_vm"])
