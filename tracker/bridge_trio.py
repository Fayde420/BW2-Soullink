"""AutoTracker-Brücke für Trio. Aufruf:  python bridge_trio.py --player spieler1|spieler2|spieler3

Die eigentliche Arbeit macht bw2_bridge.py (muss im selben Ordner liegen).
"""
from bw2_bridge import main

if __name__ == "__main__":
    main("Trio")
