"""
SoulSilver AutoTracker — liest aus der ROM, wo welches Item liegt

Dasselbe wie bw2_rom.py, nur für SoulSilver (deutsche Fassung): gleiches
Ergebnis, gleiche Verpackung für die Datenbank, andere Fundstellen in der ROM.
Aufbau laut pret/pokeheartgold. Die ROM wird nur gelesen.

    python hgss_rom.py "Pfad/zur/ROM.nds"        zeigt die Liste an
"""
from __future__ import annotations

import re
import struct
import sys
from pathlib import Path

import bw2_rom
from bw2_rom import u16, u32

SPECIES, SCRIPTS, EVENTS = "a/0/0/2", "a/0/1/2", "a/0/3/2"
# In der arm9.bin (ausgepackt): Kartentabelle und Liste der versteckten Items
ZONES, ZONE_COUNT, ZONE_SIZE = 0xF6B94, 540, 24
HIDDEN, HIDDEN_COUNT = 0xFA50C, 231
BALLS = 141                                    # Skriptdatei mit allen Item-Bällen
HIDDEN_FLAGS = 800                             # Merker des versteckten Items Nummer 0
LAST_ITEM = 536
# Die Sonderläden: Liste von Zeigern auf Item-Nummern bis 0xFFFF
SHOPS = 0x10FA1C
RAM = 0x02000000


class Rom(bw2_rom.Rom):
    GAMES, GAME_NAME = ("IPGD",), "SoulSilver (deutsch)"

    def arm9(self) -> bytes:
        """Das Hauptprogramm, ausgepackt (BLZ: von hinten nach vorn gepackt)."""
        packed = self._read(u32(self.head, 0x20), u32(self.head, 0x2C))
        # Hinter dem Programm können 12 Byte Anhang stehen, die nicht dazugehören.
        if u32(packed, len(packed) - 12) == 0xDEC00621:
            packed = packed[:-12]
        extra, info = u32(packed, len(packed) - 4), u32(packed, len(packed) - 8)
        if not extra or info & 0xFFFFFF > len(packed):
            return packed                      # schon ausgepackt (so speichert es der Randomizer)
        out = bytearray(packed) + bytearray(extra)
        src, stop, dst = len(packed) - (info >> 24), len(packed) - (info & 0xFFFFFF), len(out)
        while src > stop:
            src -= 1
            flags = out[src]
            for bit in range(7, -1, -1):
                if src <= stop:
                    break
                if flags >> bit & 1:
                    src -= 2
                    pair = u16(out, src)
                    for _ in range((pair >> 12) + 3):
                        dst -= 1
                        out[dst] = out[dst + (pair & 0xFFF) + 3]
                else:
                    src, dst = src - 1, dst - 1
                    out[dst] = out[src]
        return bytes(out)


# Befehle im Skript: 29 00 = Variable setzen, 14 00 = Unterprogramm rufen,
# 7D 00 = Item geben, 7F 00 = ist Platz?; Unterprogramm 0x804 öffnet Sonderladen N
BALL = rb"\x29\x00\x08\x80(..)\x29\x00\x09\x80"
GIFT = (rb"\x29\x00\x04\x80(..)\x29\x00\x05\x80[\x01-\x63]\x00"
        rb"(?:\x7f\x00|\x14\x00(?:\xd8|\xf1)\x07|\x7d\x00)")
SHOP = rb"\x29\x00\x04\x80([\x00-\x1d])\x00\x14\x00\x04\x08"


def read_items(path: Path) -> dict:
    rom = Rom(Path(path))
    try:
        program, scripts = rom.arm9(), rom.archive(SCRIPTS)
        events, species = rom.archive(EVENTS), rom.archive(SPECIES)
    finally:
        rom.close()
    balls = {n: u16(m[1], 0) for n, m in bw2_rom._script_items(scripts[BALLS], BALL).items()}
    hidden = {}
    for at in range(HIDDEN, HIDDEN + HIDDEN_COUNT * 8, 8):
        hidden[u16(program, at + 6)] = u16(program, at)

    entries, seen_events, seen_scripts = [], set(), {BALLS}

    def add(item: int, zone: int, kind: str, flag: int = 0) -> None:
        if 0 < item <= LAST_ITEM:
            entries.append((item, zone, kind, flag))

    for zone in range(ZONE_COUNT):
        head = program[ZONES + zone * ZONE_SIZE:ZONES + (zone + 1) * ZONE_SIZE]
        number = u16(head, 16)
        if number not in seen_events and number < len(events):
            seen_events.add(number)
            data = events[number]
            things = u32(data, 0)
            for at in range(4, 4 + things * 20, 20):
                index = u16(data, at) - 8000
                if index in hidden:
                    add(hidden[index], zone, "h", HIDDEN_FLAGS + index)
            start = 4 + things * 20
            for at in range(start + 4, start + 4 + u32(data, start) * 32, 32):
                script = u16(data, at + 10) - 7000
                if script in balls:
                    add(balls[script], zone, "b", u16(data, at + 8))
        number = u16(head, 6)
        if number not in seen_scripts and number < len(scripts):
            seen_scripts.add(number)
            for item in dict.fromkeys(u16(m[1], 0) for m in re.finditer(GIFT, scripts[number], re.S)):
                add(item, zone, "g")
            for shop in {m[1][0] for m in re.finditer(SHOP, scripts[number], re.S)}:
                at = u32(program, SHOPS + shop * 4) - RAM
                while 0 < at < len(program) - 1 and u16(program, at) != 0xFFFF:
                    add(u16(program, at), zone, "s")
                    at += 2

    # Lernbare TMs/VMs: 100 Bits ab Byte 28, die letzten acht sind die VMs
    vm = 0xFF << 92
    all_vm = all(int.from_bytes(species[i][28:41], "little") & vm == vm for i in range(1, 494))
    return {"entries": bw2_rom.tidy(entries), "all_vm": all_vm}


if __name__ == "__main__":
    result = read_items(Path(sys.argv[1]))
    for entry in result["entries"]:
        print("Item %3d  Zone %3d  %s  Merker %d" % entry)
    print(len(result["entries"]), "Einträge, alle VMs lernbar:", result["all_vm"])
