// Einstellungen der TRIO-Seite. index.html ist fuer Trio und Duo dieselbe Datei;
// alles, was sich unterscheidet, steht hier (Duo: Duo/site-config.js).
const SITE = {
  key: 'trio',
  title: 'Trio Soullink',
  storage: 'soullink',          // Vorsilbe fuer localStorage
  // slot = Schluessel in der Datenbank (autoTeam_<slot>, <slot>_pid ...). Nie aendern,
  // sonst passen die bestehenden Runs nicht mehr. Anzeigenamen: Website -> Ordner.
  players: [
    { slot: 'linus',  label: 'Linus',  color: '#4fc3f7' },
    { slot: 'jonah',  label: 'Jonah',  color: '#f06292' },
    { slot: 'jannik', label: 'Jannik', color: '#a5d6a7' },
  ],
  paths: { runs: '__runs__', folders: '__folders__', global: '_global', active: '_active_run', data: '' },
  runPrefix: 'run_',
  firebase: {
    apiKey: "AIzaSyBcel4-Nel9NC0QY9YhxF_uiKPkvedouts",
    authDomain: "bw2-soullink-968ec.firebaseapp.com",
    databaseURL: "https://bw2-soullink-968ec-default-rtdb.europe-west1.firebasedatabase.app",
    projectId: "bw2-soullink-968ec",
    storageBucket: "bw2-soullink-968ec.firebasestorage.app",
    messagingSenderId: "285784713949",
    appId: "1:285784713949:web:433825a7ffaf4bf91f8934",
  },
  // active: true  = jeder meldet sich mit eigenem Namen und Passwort an
  //                 (Konten einrichten: firebase/ANLEITUNG.md)
  // active: false = ein Passwort fuer alle; es steht hier lesbar und haelt
  //                 niemanden auf, der es darauf anlegt.
  login: { active: false, names: ['Linus', 'Jonah', 'Jannik', 'Glenn'], password: 'Stinker' },
};
