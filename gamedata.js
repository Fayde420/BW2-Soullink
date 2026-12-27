// Routen und Arenen von Schwarz 2 / Weiss 2 — fuer alle drei Seiten gleich.
// Neue Runs bekommen diese Liste; bestehende Runs behalten ihre gespeicherte.
// Die Namen sind Schluessel (Map-Zuordnungen, Encounter): nicht umbenennen.
// SoulSilver hat eine eigene Fassung dieser Datei: Soulsilver/gamedata.js.

// Was die Spiele unterscheidet und nicht in einer Tabelle steht
const GAME = {
  name: 'Pokémon Schwarz 2', gen: 5, starterVersion: '2.2',
  tms: 95,                               // so viele TMs; was in POKEDATA.tms danach kommt, sind VMs
  shakes: 3,                             // so oft muss ein Ball wackeln
  // Orden gibt es hier der Reihe nach, gueltig sind also nur 0, 1, 3, 7, 15 ...
  badgesOk: b => b < 256 && (b & (b + 1)) === 0,
  // Mindest-Level je Anzahl Orden, weit unter den Arenaleitern
  badgeMinLevel: [0, 6, 9, 12, 15, 18, 22, 26, 28],
  // Wie viele Begegnungen am Anfang einer Route nicht zaehlen (Bells Fang-Demo). Nur
  // fuer alte Bridges: ab 3 erkennt das Lua-Skript die Demo selbst (demo: false).
  tutorialSkip: { 'Route 19': 1 },
};

function initRoutes() {
  return [
    ['Eventura City', 'Stadt', 'Starter'],
    ['Route 19', 'Route', 'Gras'],
    ['Route 20', 'Route', 'Gras'],
    ['Dausing-Hof', 'Gebiet', 'Gras'],
    ['Vapydro-City', 'Stadt', '–'],
    ['Vapydro-Werke', 'Gebiet', 'Gras'],
    ['Stratos-Kanalisation', 'Höhle', '–'],
    ['Alter Fluchtweg', 'Höhle', '–'],
    ['Stratos City (Park)', 'Stadt', 'Gras'],
    ['Route 4', 'Route', 'Sand'],
    ['Route 4 (Static)', 'Static', 'Static', 'Lv25 · S2: Do · W2: Mo'],
    ['Wüstenresort', 'Gebiet', 'Sand'],
    ['Alter Palast', 'Dungeon', '–'],
    ['Alter Palast (Static)', 'Static', 'Static', 'Nach Seismo Orden'],
    ['Route 5', 'Route', 'Gras'],
    ['Route 5 (Static)', 'Lichtung', 'Static'],
    ['Route 16', 'Route', 'Gras'],
    ['Hain der Täuschung', 'Gebiet', 'Gras'],
    ['Marea-Zugbrücke', 'Gebiet', 'Schwarze Punkte'],
    ['Marea City', 'Stadt', 'Static'],
    ['Route 6', 'Route', 'Gras'],
    ['Route 6 (Static)', 'Geschenk', 'Static'],
    ['Elektrolithhöhle', 'Höhle', '–'],
    ['Panaero-Höhle', 'Höhle', '–'],
    ['Kammer der Weisung', 'Höhle', '–'],
    ['Route 7', 'Route', 'Hohes Gras'],
    ['Turm des Himmels', 'Dungeon', '–'],
    ['Janusberg', 'Gebiet', 'Gras'],
    ['Bizarro-Haus', 'Dungeon', '–'],
    ['Ondula', 'Stadt', 'Wasser'],
    ['Bucht von Ondula', 'Gebiet', 'Wasser'],
    ['Bucht von Ondula (Static)', 'Static', 'Static', 'Lv40 · S2: Mo · W2: Do'],
    ['Strandgrotte', 'Höhle', '–'],
    ['Strandgrotte (Static)', 'Static', 'Static', 'Lv42'],
    ['Route 14', 'Route', 'Gras'],
    ['Route 13', 'Route', 'Gras/Legi'],
    ['Route 13 (Static)', 'Static', 'Static', 'Lv45'],
    ['Route 12', 'Route', 'Gras'],
    ['Dorfbrücke', 'Gebiet', 'Gras/Wasser'],
    ['Route 11', 'Route', 'Gras/Wasser/Legi'],
    ['Route 11 (Static)', 'Static', 'Static', 'Lv45'],
    ['Route 9', 'Route', 'Gras'],
    ['Abidaya City', 'Stadt', 'Wasser'],
    ['Route 21', 'Route', 'Wasser'],
    ['Route 22', 'Route', 'Gras/Legi'],
    ['Route 22 (Static)', 'Static', 'Static', 'Lv45'],
    ['Riesengrotte', 'Höhle', '–'],
    ['Route 23', 'Route', 'Gras'],
    ['Schrein der Ernte', 'Gebiet', 'Gras'],
    ['Siegesstraße', 'Höhle', '–'],
  ].map(([name, type, method, note]) => ({ name, type, method, done: false, note: note || '' }));
}

// gymState in der Datenbank ist 0-basiert: Index in dieser Liste, nicht "num".
// Der Index ist auch die Nummer des Ordens im Spiel, wenn dort kein "bit" steht.
const GYMS = [
  { num: 1, name: 'Eventura City',  leader: 'Cheren',    type: 'Normal',  lvl: '13/11', badge: 'Grundorden' },
  { num: 2, name: 'Vapydro City',   leader: 'Mica',      type: 'Gift',    lvl: '18/16', badge: 'Giftorden' },
  { num: 3, name: 'Stratos City',   leader: 'Artie',     type: 'Käfer',   lvl: '24/22', badge: 'Käferorden' },
  { num: 4, name: 'Rayono City',    leader: 'Kamilla',   type: 'Elektro', lvl: '30/28', badge: 'Voltorden' },
  { num: 5, name: 'Marea City',     leader: 'Turner',    type: 'Boden',   lvl: '33/31', badge: 'Seismo-Orden' },
  { num: 6, name: 'Panaero City',   leader: 'Géraldine', type: 'Flug',    lvl: '39/37', badge: 'Jetorden' },
  { num: 7, name: 'Twindrake City', leader: 'Lysander',  type: 'Drache',  lvl: '48/46', badge: 'Legendenorden' },
  { num: 8, name: 'Abidaya City',   leader: 'Benson',    type: 'Wasser',  lvl: '51/49', badge: 'Wellenorden' },
  // Endgame — keine Orden, daher eigene Überschrift statt "GYM N".
  { num: 9,  name: 'Liga',     leader: 'Top Vier', type: '', lvl: '58', badge: '', label: 'LIGA' },
  { num: 10, name: 'Champion', leader: '',         type: '', lvl: '59', badge: '', label: 'CHAMPION' },
];

// Wo ist Karte Nr. n ("mapHeader")? Die Ortsnamen aus dem Spiel, der Reihe nach;
// "Orion City*10" heisst: zehn Karten nacheinander. Bei jeder ROM gleich.
const ZONES = `
Schwarze Stadt*6,Orion City*10,Septerna City*11,Septerna-Tor,Stratos City*23,Stratos-Tor,MS Einall Royal,
Stratos City*4,Medaillenamt,Stratos City*4,Rayono City*4,Weichenstation*9,Kampfmetro*2,Musiktheater*2,
Rayono City*11,Rayono-Tor*3,Rayono City*3,Marea City*11,Panaero City*6,Nevaio City*7,Twindrake City*11,
Twindrake-Tor*3,Twindrake City*2,Pokémon Liga*11,Turm der Einheit*3,*2,Traumbrache*2,Ewigenwald*2,
Feld der Besinnung,Wüstenresort*2,Routentor,Alter Palast*31,PWT*3,Elektrolithhöhle*4,Wendelberg*7,
Drachenstiege*9,Siegesstraße*15,Kammer der Prüfung,Riesengrotte*5,Freiheitsgarten*3,P2-Labor*2,Bucht von Ondula,
Unterwasserruine*8,Himmelspfeilbrücke,Brückentor*3,Marea-Zugbrücke,Zylinderbrücke,Dorfbrücke*8,Wunderbrücke,
Schloss von N*15,Kontaktebene,Kontaktebenenhain*9,Rayono City,Marea City,Panaero City,Nevaio City,
Twindrake City,Schwarze Stadt,Weißer Wald,Tiefkühlcontainer,Elektrolithhöhle,Wendelberg,Drachenstiege,
Riesengrotte,Marea-Zugbrücke,Zylinderbrücke,Wunderbrücke,Route 5,Route 6,Route 7,Route 8,Route 9,Route 11,
Route 12,Route 13,Route 14,Route 15,Route 16,Tessera,Ondula,Route 1,Routentor,Route 2,Gavina-Tor,Route 3*3,
Grundwassersenke*2,Route 4*3,Route 5*2,Route 6*2,Panaero-Höhle*2,Kammer der Weisung,Route 6,Route 7,
Turm des Himmels*5,Route 7*2,Route 8,Moor von Nevaio,Brückentor,Route 9,Brückentor,Kaufhaus*2,
Höhle der Schulung*3,Route 10*10,Route 11,Brückentor,Route 11,Route 12,Brückentor,Route 13*2,Ondula-Tor,
Route 13,Route 14,Schwarztor,Schrein der Ernte*2,Route 15,Schwarztor,Brückentor,Porterlabor,Route 15,Route 16,
Brückentor,Hain der Täuschung*2,Route 18*2,Avenitia*8,Gavina*9,Tessera*6,Ondula*2,Brückentor,Ondula*3,Ferrula*4,
,Route 17,Weißer Wald*3,Eventura City*10,Route 19,Eventura-Tor,Dausing*5,Dausing-Hof*2,Route 20,Vapydro-Tor,
Vapydro City*5,Vapydro-Tor,Vapydro City*2,Vapydro-Werke*2,Monsentiero*3,Janusberg,Bizarro-Haus,Route 21,
Unterseetunnel,Abidaya City*6,Brückentor,Abidaya City*2,Route 22,Route 23*3,Weiße Baumhöhle,Schwarzes Hochhaus,
Weiße Baumhöhle,Schwarzes Hochhaus,Weiße Baumhöhle,Schwarzes Hochhaus*2,Weiße Baumhöhle,Schwarzes Hochhaus,
Weiße Baumhöhle,Stratos City,Eventura City,Einklangspassage*2,Weiße Baumhöhle,Schwarzes Hochhaus,Stratos City,
Stratos-Kanalisation*5,Stratos City*2,Vapydro City,Alter Fluchtweg*3,Turner-Pfad*3,Wendelberg,Bizarro-Haus*5,
Strandgrotte*2,Beschwörungshöhle,Versteckte Lichtung,Route 4*12,Janusberg*12,Marea City*8,Route 4,
Plasma-Fregatte*13,Unterirdische Ruine,Pokéwood*3,Bizarro-Haus*4,Siegesstraße,Pokéwood,Plasma-Fregatte*9,
Naturschutzgebiet,Rayono City,Pokéwood,Siegesstraße*10,Orion City,Septerna City,Ondula,Dausing,Twindrake City,
Siegesstraße,Marea City,Riesengrotte,Dorfbrücke,Musiktheater,Elektrolithhöhle,Monsentiero,Unterirdische Ruine*2,
Steingipfelkammer,Eisbergkammer,Eisenkammer,Schwurhain`.replace(/\n/g, '').split(',').flatMap(z => {
  const [name, n] = z.split('*');
  return Array(Number(n) || 1).fill(name);
});
// Orte, die in der Routen-Liste anders heissen
const ROUTE_OF_PLACE = {
  'Vapydro City': 'Vapydro-City', 'Stratos City': 'Stratos City (Park)', 'Versteckte Lichtung': 'Route 5 (Static)',
};
