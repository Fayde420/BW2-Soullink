"""
BW2 AutoTracker — Brücke  state.json → Firebase

Gemeinsamer Kern für den BW2-Tracker-Starter (tools/launcher) und für
bridge.py / bridge_duo.py / bridge_trio.py. Nur Python-Standardbibliothek.

Geschrieben wird immer nur, was sich geändert hat, und zwar in EINEM Vorgang:

  autoTeam_<slot>/...      Team, Box, Gegner, Map, Orden, Beutel  (Solo: autoTeam)
  items_<slot>             was laut ROM wo liegt (bw2_rom.py)     (Solo: items)
  log_<slot>/enc/<pid>     wilde Begegnung; die Website verbucht und löscht sie
  log_<slot>/ko/<pid>      Pokémon mit 0 KP
  log_<slot>/last          PID des letzten protokollierten Gegners
  log_<slot>/balls         ab hier zählen Tode (siehe _deaths_count)
                                                          (Solo: log)

Bei SoulSilver liegt das unter daten/<runde>/<team>, und der Platz im Team ergibt
sich aus dem Konto. Dazu kommt, was auch die Gegner sehen dürfen:

  rangliste/<runde>/<team>/<slot>   Orden, höchstes Level, Liga geschafft?

Durch das Protokoll geht keine Begegnung und kein Tod verloren, auch wenn
gerade niemand die Website offen hat oder kurz das Internet weg ist.

Ohne Pokémon im Team (Titelbild, ROM lädt gerade) steht im Speicher nur Müll:
dann meldet sich die Brücke nur als "läuft" und lässt die Daten in Ruhe.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime
from pathlib import Path

import bw2_rom
import hgss_rom

VERSION = 4                  # "bridge" im Live-Stand; ab 2 gibt es das Protokoll
POLL_INTERVAL = 0.5          # Sekunden zwischen zwei Blicken in die state.json
RUN_CHECK_INTERVAL = 3.0     # Sekunden zwischen Abfragen des aktiven Runs
HEARTBEAT = 3.0              # so oft melden, wenn sich im Spiel nichts ändert
SERVER_TIME = {".sv": "timestamp"}
BALLS = {*range(1, 17), *range(492, 500), 576}       # Item-Nummern aller Bälle


def account_key(name: str) -> str:
    return re.sub(r"[^a-z0-9]", "", name.lower())


def account_email(name: str) -> str:
    """Firebase kennt nur E-Mail-Adressen; diese gibt es nicht, sie sind nur Kontonamen."""
    return account_key(name) + "@bw2-tracker.example"


# players: Aufrufname -> Slot in der Datenbank. Bei Trio heißen die Slots aus
# historischen Gründen linus/jonah/jannik; daran hängen alle bestehenden Runs.
# api_key ist die öffentliche Web-Kennung aus der site-config.js, kein Geheimnis.
# accounts: wer ein eigenes Konto hat (siehe firebase/ANLEITUNG.md). Das Konto
# gehört zur Person, nicht zum Slot — die Plätze wechseln von Runde zu Runde.
MODES = {
    "Trio": {
        "firebase": "https://bw2-soullink-968ec-default-rtdb.europe-west1.firebasedatabase.app",
        "api_key": "AIzaSyBcel4-Nel9NC0QY9YhxF_uiKPkvedouts",
        "namespace": "", "runs": "__runs__/", "data": "",
        "players": {"spieler1": "linus", "spieler2": "jonah", "spieler3": "jannik"},
        "accounts": ("Linus", "Jonah", "Jannik", "Glenn"),
    },
    "Duo": {
        "firebase": "https://bw2-duo-default-rtdb.europe-west1.firebasedatabase.app",
        "api_key": "AIzaSyD7taVvPbBvk-E-nTWeyEvZelmv1TcnzTc",
        "namespace": "", "runs": "__runs__/", "data": "",
        "players": {"p1": "p1", "p2": "p2"},
        "accounts": ("Linus", "Jonah", "Jannik", "Glenn"),
    },
    "Solo": {
        "firebase": "https://bw2-nuzlocke-default-rtdb.europe-west1.firebasedatabase.app",
        "api_key": "AIzaSyDpb4vbA0FSgPN1rYIzZHv0vHJjZtuFVTI",
        "namespace": "slt_9k3xq7m2/", "runs": "runs/", "data": "slt_9k3xq7m2/data/",
        "players": {},
        "accounts": ("Linus",),
    },
    # rounds: Zweierteams, die gegeneinander spielen (Soulsilver/runden.js). Wer in
    # welchem Team ist, steht in der Runde — darum gibt es hier keine "players".
    # Die beiden Werte stammen aus der site-config.js des neuen Firebase-Projekts.
    "SoulSilver": {
        "firebase": "https://soulsilver2v2-default-rtdb.europe-west1.firebasedatabase.app",
        "api_key": "AIzaSyAzmw1Pch3VODOmQzPOJLyN-R-XsSsDS94",
        "namespace": "", "runs": "runden/", "data": "daten/", "active": "aktiv",
        "rounds": True, "slots": ("p1", "p2"), "players": {},
        "accounts": ("Linus", "Jannik", "Glenn", "Jonah", "Lukas", "Niklas", "Emily", "Tamina"),
    },
}
# Was noch kein Firebase-Projekt hat, taucht im Starter nicht auf.
READY = [mode for mode, cfg in MODES.items() if "HIER-EINTRAGEN" not in cfg["firebase"] + cfg["api_key"]]
CHAMPION_FLAG = 0x964         # SoulSilver: dieser Merker geht mit dem ersten Sieg über die Liga an

# Felder aus der state.json. Fehlt eines (z. B. "enemy" nach dem Kampf), wird es
# auch in der Datenbank geleert.
BATTLE_FIELDS = ("enemy", "enemyTeam", "enemyField", "battleType", "battleKind", "ownHP")
FIELDS = ("mapHeader", "mapHeaderChild", "mapHeaderParent", "team", "box", "badges",
          "teamCount", "boxCount", "bag", "got") + BATTLE_FIELDS


def request(url: str, method: str = "GET", body=None, timeout: float = 5):
    req = urllib.request.Request(url, method=method,
                                 data=None if body is None else json.dumps(body).encode("utf-8"))
    req.add_header("Content-Type", "application/json")
    with urllib.request.urlopen(req, timeout=timeout) as res:
        text = res.read().decode("utf-8")
    return json.loads(text) if text else None


def explain(e: Exception) -> str:
    if isinstance(e, urllib.error.HTTPError):
        if e.code in (401, 403):
            return "Firebase lehnt ab: Anmeldung (Name + Passwort) fehlt oder der Run wurde gelöscht."
        return f"Firebase HTTP {e.code}: {e.reason}"
    if isinstance(e, urllib.error.URLError):
        return f"Netzwerk: {e.reason}"
    return str(e) or type(e).__name__


def auth_call(api_key: str, action: str, **body) -> dict:
    """Firebase-Anmeldedienst. Lehnt er ab, steht sein Fehlercode im PermissionError."""
    try:
        return request(f"https://identitytoolkit.googleapis.com/v1/accounts:{action}?key={api_key}", "POST", body)
    except urllib.error.HTTPError as e:
        if e.code != 400:
            raise
        raise PermissionError(json.loads(e.read())["error"]["message"].split(" ")[0]) from None


# Fehlercodes, solange die Anmeldung im Firebase-Projekt noch nicht eingeschaltet ist
LOGIN_OFF = ("CONFIGURATION_NOT_FOUND", "OPERATION_NOT_ALLOWED", "PASSWORD_LOGIN_DISABLED")


class Login:
    """Anmeldung mit Name + Passwort; das Zugangs-Token gilt je eine Stunde."""

    def __init__(self, api_key: str, name: str, password: str):
        self.api_key, self.name, self.password = api_key, name, password
        self._token, self._until = "", 0.0

    def token(self) -> str:
        """Token für ?auth=... — leer, solange es im Projekt noch keinen Login gibt."""
        if time.time() >= self._until:
            try:
                res = auth_call(self.api_key, "signInWithPassword", email=account_email(self.name),
                                password=self.password, returnSecureToken=True)
            except PermissionError as e:
                if str(e) not in LOGIN_OFF:
                    raise PermissionError(f"Anmeldung als {self.name} abgelehnt — Name und Passwort prüfen."
                                          if "TOO_MANY" not in str(e) else
                                          "Zu viele Anmeldeversuche — ein paar Minuten warten.") from None
                res = {"idToken": "", "expiresIn": "900"}
            self._token = res["idToken"]
            self._until = time.time() + int(res["expiresIn"]) - 300
        return self._token

    def query(self) -> str:
        token = self.token()
        return f"?auth={token}" if token else ""

    def reset(self) -> None:
        self._until = 0.0


class Bridge(threading.Thread):
    """Beobachtet state.json und hält den aktiven Run in Firebase aktuell.

    report(art, text) meldet zurück; art ist "info", "run", "push" oder "error".
    """

    def __init__(self, mode: str, slot: str | None, state_file: Path, report,
                 rom: Path | None = None, run_id: str | None = None,
                 account: str = "", password: str = ""):
        super().__init__(daemon=True)
        self.cfg = MODES[mode]
        self.state_file = Path(state_file)
        self.report = report
        self.rom = rom
        self.starters: list[str] | None = None
        self.items: dict | None = None
        self.fixed_run = run_id
        self.login = Login(self.cfg["api_key"], account, password) if account and password else None
        self.account = account_key(account)
        self._use_slot(slot)

        self.stop_flag = threading.Event()
        self.pushes = 0
        self.run_id: str | None = None
        self._last_run_check = 0.0
        self._last_error = ""
        self._enemy_pid = None
        self._reset_run_state()
        self._mtime = 0.0
        self._last_push = 0.0
        self._warned = False
        self._created = time.time()

    def _use_slot(self, slot: str | None) -> None:
        self.slot = slot
        suffix = f"_{slot}" if slot else ""
        self.live_key, self.log_key, self.starters_key, self.items_key = (
            n + suffix for n in ("autoTeam", "log", "starters", "items"))

    def _reset_run_state(self) -> None:
        self.sent: dict = {}              # was in der Datenbank steht (je Feld)
        self.pending: dict = {}           # noch nicht übertragene Ereignisse
        self.known_enemies: set = set()   # Gegner, die schon protokolliert sind
        self.fainted: set = set()         # PIDs mit 0 KP, die schon protokolliert sind
        self.balls = None                 # PID, siehe _deaths_count
        self.rom_sent = False             # Starter und Fundorte: einmal je Run
        self.rank: dict | None = None     # zuletzt gemeldeter Stand für die Rangliste

    def _read_rom(self) -> None:
        """Starter aus der Logdatei, Fundorte aus der ROM. Fehlt etwas, geht es ohne weiter."""
        if not self.rom:
            return
        self.starters = parse_starters(self.rom)
        # Nur die Anzahl: die Namen verraet die Website erst auf Klick
        self.report("info", f"{len(self.starters)} Starter gelesen." if self.starters
                    else "Keine Randomizer-Logdatei neben der ROM — Starter bleiben leer.")
        try:
            self.items = (hgss_rom if self.cfg.get("rounds") else bw2_rom).read_items(self.rom)
            self.report("info", f"{len(self.items['entries'])} Item-Fundorte aus der ROM gelesen.")
        except Exception as e:             # andere Edition, beschädigte Datei ...
            self.report("info", f"Item-Fundorte nicht lesbar ({explain(e)}) — der Items-Tab zeigt nur den Beutel.")

    # ── Datenbank ──
    def _db(self, path: str, method: str = "GET", body=None):
        url = f"{self.cfg['firebase']}/{urllib.parse.quote(path)}.json"
        if self.login:
            url += self.login.query()
        try:
            return request(url, method, body)
        except urllib.error.HTTPError as e:
            if e.code in (401, 403) and self.login:
                self.login.reset()
            raise

    def _run_path(self, run_id: str, rest: str = "") -> str:
        return self.cfg["data"] + run_id + rest

    # ── Aktiver Run ──
    def _active_run(self) -> tuple:
        """(Run, Platz im Team) laut Datenbank; der Run ist None, wenn gerade keiner läuft."""
        active = self._db(self.cfg["namespace"] + self.cfg.get("active", "_active_run"))
        if not self.cfg.get("rounds") or not active:
            return active, self.slot
        for team, members in (self._db(f"runden/{active}/teams") or {}).items():
            for slot in self.cfg["slots"]:
                if members.get(slot) == self.account:
                    return f"{active}/{team}", slot
        return None, self.slot

    def _follow_run(self) -> None:
        """Dem Run folgen, der auf der Website aktiv ist."""
        slot = self.slot
        if self.fixed_run:
            new = self.fixed_run
        else:
            if self.run_id and time.time() - self._last_run_check < RUN_CHECK_INTERVAL:
                return
            new, slot = self._active_run()
            self._last_run_check = time.time()
        if not isinstance(new, str) or not new:
            if self.run_id or not self._warned:
                self.report("info", "Gerade läuft keine Runde, in der du mitspielst." if self.cfg.get("rounds")
                            else "Kein aktiver Run — auf der Website einen anlegen oder aktivieren.")
                self._warned = True
            self.run_id = None
            return
        if new == self.run_id and slot == self.slot:
            return
        # Erst alles in den alten Run bringen, was noch aussteht.
        if self.run_id and self.pending:
            try:
                self._db(self._run_path(self.run_id), "PATCH", self.pending)
            except urllib.error.HTTPError:
                pass                       # alter Run ist gelöscht
            self.pending = {}
        self._use_slot(slot)
        last = self._db(self._run_path(new, f"/{self.log_key}/last"))
        revived = self._db(self._run_path(new, "/revived")) or {}
        balls = self._db(self._run_path(new, f"/{self.log_key}/balls"))
        name = self._db(f"{self.cfg['namespace']}{self.cfg['runs']}{new.split('/')[0]}/name")
        old_fainted, old_enemy = self.fainted, self._enemy_pid
        self._reset_run_state()
        self.run_id, self.balls = new, balls
        # Der Gegner aus dem letzten Kampf kann noch im Speicher stehen, und ein
        # besiegtes Team gehört zum alten Run: beides zählt im neuen nicht.
        self.known_enemies = {last, old_enemy} - {None}
        self.fainted = {int(p) for p in _keys(revived)} | old_fainted
        self._mtime = 0.0
        self._warned = False
        self.report("run", str(name or new))

    # ── Ereignisse ──
    def _deaths_count(self, state: dict) -> bool:
        """Vor den ersten Pokébällen zählt kein Tod: Der erste Rivalenkampf darf verloren gehen.

        Waren einmal Bälle im Beutel, zählt ab da jeder Tod, auch wenn sie aufgebraucht
        sind. Gemerkt wird das mit der PID des ersten Pokémon. So gilt es nicht für einen
        neuen Spielstand, wenn beim Anlegen des Runs noch das alte Spiel lief.
        """
        pids = [m["pid"] for m in (state.get("team") or []) + (state.get("box") or []) if m.get("pid")]
        bag = state.get("bag")
        if bag is None or self.balls in pids:       # None: eigenes Lua-Skript ohne Beutel
            return True
        if pids and any(int(item.split(":")[0]) in BALLS for item in bag.split(",") if item):
            self.balls = self.pending[f"{self.log_key}/balls"] = pids[0]
            return True
        return len(pids) > 1                        # ein zweites Pokémon gibt es nur mit Bällen

    def _collect(self, state: dict) -> None:
        enemy = state.get("enemy") or {}
        pid = self._enemy_pid = enemy.get("pid") or None
        if pid and enemy.get("species") and state.get("battleType") == "wild" and pid not in self.known_enemies:
            # demo: Bells Fang-Demo meldet die Lua als eigenen Kampf-Typ, sie landet nie
            # hier. Die Website muss auf Route 19 also nichts mehr überspringen.
            entry = {"species": enemy["species"], "map": state.get("mapHeader"), "at": SERVER_TIME, "demo": False}
            partner = next((m.get("pid") for m in state.get("enemyTeam") or []
                            if m.get("pid") and m["pid"] != pid), None)
            if partner:                    # wilder Doppelkampf im dunklen Gras
                entry["pid2"] = partner
            self.pending[f"{self.log_key}/enc/{pid}"] = entry
            self.pending[f"{self.log_key}/last"] = pid
            self.known_enemies = {pid}

        count = self._deaths_count(state)
        for m in state["team"]:
            pid, hp = m.get("pid"), m.get("curHP")
            if not pid or hp is None:
                continue
            if hp > 0:
                if pid in self.fainted:
                    self.fainted.discard(pid)
                    self.pending[f"revived/{pid}"] = None
            elif pid not in self.fainted:
                self.fainted.add(pid)
                if not count:              # wie von Hand wiederbelebt: gilt, bis es wieder KP hat
                    self.pending[f"revived/{pid}"] = True
                    continue
                self.pending[f"{self.log_key}/ko/{pid}"] = {
                    "species": m.get("species"), "nick": m.get("nick"), "level": m.get("level"), "at": SERVER_TIME}

    def _changes(self, state: dict) -> dict:
        if self.items and state.get("flags"):
            state["got"] = bw2_rom.collected(self.items["entries"], bytes.fromhex(state["flags"]))
        upd = {}
        for k in FIELDS:
            v = state.get(k)
            if k not in self.sent or self.sent[k] != v:
                upd[k] = v
        return upd

    def _push_rank(self, state: dict) -> None:
        """Stand für die Rangliste, nur wenn er sich geändert hat.

        Gemeldet wird immer der Spielstand von jetzt: Lief beim Start der Runde noch
        ein alter mit acht Orden, stimmt die Rangliste mit dem neuen wieder.
        """
        path = f"rangliste/{self.run_id}/{self.slot}"
        if self.rank is None:
            self.rank = {**dict.fromkeys(("orden", "level", "liga"), 0), **(self._db(path) or {})}
        flags = bytes.fromhex(state.get("flags") or "")
        champion = len(flags) > CHAMPION_FLAG // 8 and flags[CHAMPION_FLAG // 8] >> CHAMPION_FLAG % 8 & 1
        mons = state["team"] + (state.get("box") or [])
        now = {"orden": state.get("badges") or 0, "level": max(m.get("level") or 0 for m in mons),
               "liga": (self.rank["liga"] or SERVER_TIME) if champion else 0}
        if any(now[k] != self.rank[k] for k in now):
            self._db(path, "PATCH", {**now, "at": SERVER_TIME})
            self.rank = {**now, "liga": 1 if champion else 0}

    # ── Ein Durchgang ──
    def step(self) -> None:
        self._follow_run()
        if not self.run_id:
            return
        try:
            mtime = self.state_file.stat().st_mtime
            if mtime == self._mtime:
                return
            state = json.loads(self.state_file.read_text(encoding="utf-8"))
        except (FileNotFoundError, PermissionError):
            if not self._mtime and not self._warned and time.time() - self._created > 20:
                self._warned = True
                self.report("info", "Noch keine state.json — läuft das Lua-Skript?")
            return
        except ValueError:
            return                         # die Lua schreibt gerade — nächste Runde
        if not isinstance(state, dict):
            return
        # Falsches Spiel zum Modus: dessen Karten- und Item-Nummern wären hier Unsinn.
        if (state.get("game") == "SoulSilver") != bool(self.cfg.get("rounds")):
            raise ValueError(f"In BizHawk läuft {state.get('game') or 'Schwarz 2 / Weiß 2'} — das passt nicht zum Modus.")

        changed = {}
        if state.get("team"):
            self._collect(state)
            changed = self._changes(state)
            if self.cfg.get("rounds"):
                self._push_rank(state)
        if not changed and not self.pending and time.time() - self._last_push < HEARTBEAT:
            self._mtime = mtime
            return
        upd = {f"{self.live_key}/{k}": v for k, v in changed.items()}
        # serverAt setzt Firebase selbst: die Uhr dieses PCs darf falsch gehen.
        upd[f"{self.live_key}/serverAt"] = SERVER_TIME
        upd[f"{self.live_key}/bridge"] = VERSION
        if changed:
            upd[f"{self.live_key}/updatedAt"] = state.get("updatedAt")
        if not self.rom_sent:
            if self.starters:
                upd[self.starters_key] = self.starters
            if self.items:
                upd[self.items_key] = {"list": bw2_rom.pack(self.items["entries"]), "allVm": self.items["all_vm"]}
        upd.update(self.pending)
        self._db(self._run_path(self.run_id), "PATCH", upd)

        self.sent.update(changed)
        self.pending, self.rom_sent = {}, True
        self._mtime = mtime
        self._last_push = time.time()
        self._last_error = ""
        self.pushes += 1
        self.report("push", f"Team {len(state.get('team') or [])} · Map {state.get('mapHeader', '?')}"
                    if state.get("team") else "warte auf Spielstand")

    def _leave_battle(self) -> None:
        """Beim Beenden mitten im Kampf: der Gegner soll nicht für immer stehen bleiben."""
        if self.run_id and self.sent.get("enemy"):
            try:
                self._db(self._run_path(self.run_id, "/" + self.live_key), "PATCH", dict.fromkeys(BATTLE_FIELDS))
            except Exception:              # kein Netz: die Website blendet ihn nach einer Weile selbst aus
                pass

    def run(self) -> None:
        self._read_rom()
        self.report("info", f"Warte auf {self.state_file.name} …")
        while not self.stop_flag.is_set():
            try:
                self.step()
            except Exception as e:         # nächste Runde neu versuchen, nichts geht verloren
                text = explain(e)
                if text != self._last_error:
                    self._last_error = text
                    self.report("error", text)
                self.stop_flag.wait(2)
            self.stop_flag.wait(POLL_INTERVAL)
        self._leave_battle()
        self.report("info", "Übertragung gestoppt.")


def _keys(node) -> list:
    """Schlüssel eines Knotens; Firebase liefert Zahlen-Schlüssel auch mal als Liste."""
    items = enumerate(node) if isinstance(node, list) else node.items()
    return [k for k, v in items if v]


def parse_starters(rom: Path) -> list[str] | None:
    """Die drei Starter aus der Randomizer-Logdatei neben der ROM lesen.

    Der Universal Randomizer legt bei aktiver Log-Option eine Datei
    "<ROM-Name>.log" ab. Darin steht:

        --Random Starters--
        Set starter 1 to Admurai

    Weitergegeben werden die NAMEN; die Nummern kennt die Website.
    None, wenn keine Logdatei da ist (Log-Option war aus).
    """
    for cand in (rom.with_suffix(rom.suffix + ".log"), rom.with_suffix(".log")):
        try:
            text = cand.read_text(encoding="utf-8", errors="replace")
        except OSError:
            continue
        found = re.findall(r"^Set starter (\d+) to (.+?)\s*$", text, re.M)
        if found:
            return [n for _, n in sorted(found, key=lambda t: int(t[0]))]
    return None


def main(mode: str) -> None:
    """Kommandozeile der alten Aufrufe (bridge.py, bridge_duo.py, bridge_trio.py)."""
    players = MODES[mode]["players"]
    folder = os.environ.get("AUTOTRACKER_DIR")
    default_state = (Path(folder) if folder else Path(__file__).resolve().parent) / "state.json"

    parser = argparse.ArgumentParser(
        description=f"AutoTracker-Brücke ({mode}): schickt die state.json der Lua zur Website.",
        epilog="Ist die Datenbank mit einem Login geschützt, stehen Name und Passwort in den "
               "Umgebungsvariablen BW2_NAME und BW2_PASSWORD.")
    if players:
        # Alte Slot-Namen bleiben als Aufruf gültig (vorhandene Verknüpfungen).
        names = {**players, **{slot: slot for slot in players.values()}}
        parser.add_argument("--player", required=True, choices=names, metavar="SPIELER",
                            help=" oder ".join(players))
    parser.add_argument("--run", default=None, help="fester Run statt des auf der Website aktiven")
    parser.add_argument("--state", default=default_state, type=Path, help=f"Standard: {default_state}")
    parser.add_argument("--rom", default=None, type=Path, help="eure ROM, für Starter und Item-Fundorte (optional)")
    args = parser.parse_args()

    def report(kind: str, text: str) -> None:
        prefix = {"error": "!! ", "run": "Aktiver Run: "}.get(kind, "")
        print(f"[{datetime.now():%H:%M:%S}] {prefix}{text}", flush=True)

    slot = names[args.player] if players else None
    print(f"== AutoTracker-Brücke ({mode}{', ' + args.player if players else ''}) ==")
    print(f"Beobachte: {args.state}\nBeenden mit Strg+C\n")
    bridge = Bridge(mode, slot, args.state, report, rom=args.rom, run_id=args.run,
                    account=os.environ.get("BW2_NAME", ""), password=os.environ.get("BW2_PASSWORD", ""))
    try:
        bridge.run()                       # bewusst im Hauptthread, damit Strg+C greift
    except KeyboardInterrupt:
        bridge._leave_battle()
        print("\nBrücke gestoppt.")
