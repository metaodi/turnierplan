
/*
 * Turnier-App (Coach-Ansicht). Ursprünglich als eigenständige HTML-Datei pro
 * Turnier entstanden; alle turnierspezifischen Daten kommen jetzt aus der
 * Konfiguration (D = toAppData(T), siehe src/lib/tournament.ts).
 */
export function startApp(D, T, S){
const P = T.storage_prefix;
const TIG = D.team;
const TEAM_SHORT = D.teamShort;
const SQUAD = D.squad;
const SLOTS = D.slots;
/* Feldpositionen in Anzeige-Reihenfolge (Sturm, dann Abwehr) */
const FIELD_ORDER = ["lw","cf","rw","ld","cd","rd"].filter(id=>SLOTS.some(s=>s.id===id));
/* Reihenfolge, in der die faire Verteilung die Feldspieler setzt (Abwehr zuerst) */
const FILL_ORDER = ["ld","cd","rd","lw","cf","rw"].filter(id=>SLOTS.some(s=>s.id===id));
/* Rollwechsel: Feldspieler-Slots f1…fn */
const CAR_KEYS = FIELD_ORDER.map((_,i)=>"f"+(i+1));
const SPLITS = D.splits;
const TEAMS = D.teams;
const GROUPS = D.groups;
const OWN_GROUP = D.ownGroup;
const GAMES = D.games;
const KO = D.ko;
const ALL = [...GAMES,...KO];
const GAMEMS = D.gameMs;
const GAME_MIN = D.gameMinutes;
const TIMES = D.times;
const FORMAT = `${FIELD_ORDER.length}+1`;
const HALL = (T.config && T.config.hall) || { fields: 1 };
const HALL_FIELDS = HALL.fields === 2 ? 2 : 1;
document.title = `${TEAM_SHORT} Coach · ${T.name}`;
{ const h1 = document.getElementById("teamTitle"); if(h1) h1.textContent = TIG; }
/* Offizielle Turnierseite (z. B. Spielplan des Veranstalters), nur http(s) */
{
  const a = document.getElementById("officialLink");
  const url = (T.config && T.config.officialUrl) || "";
  if(a && /^https?:\/\//i.test(url)){ a.href = url; a.hidden = false; }
}
const [TY,TM,TD] = D.date.split("-").map(Number);
const TOURNEY_DAY = new Date(TY,TM-1,TD);
const DATE_DE = TOURNEY_DAY.toLocaleDateString("de-CH",{weekday:"short",day:"numeric",month:"short",year:"numeric"});

function toDate(t){const[h,m]=t.split(".").map(Number);return new Date(TY,TM-1,TD,h,m)}
function esc(s){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}

/* Storage */
function load(k){try{return JSON.parse(localStorage.getItem(k)||"{}")||{}}catch(e){return{}}}
function store(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}}
let RES = load(P+"_res");
let TIM = load(P+"_tim");
let PEN = load(P+"_pen");
// LIN v2 structure: { g3: { split: "5-5", blocks: [ {...}, {...} ] } }
let LIN = load(P+"_lin2");
/* Geteilte Resultate (Supabase, siehe src/turnier/sync.ts): Spiele als "g<nr>",
   Penalty-Entscheide einer Gruppe als "pen:<Gruppe>". Ohne Supabase bleibt alles lokal. */
const SHARED = !!(S && S.enabled);
const canEditRes = () => !SHARED || S.canEdit();
/* Nur-Lese-Ansicht (z. B. Eltern): ohne Trainer-PIN keine Aufstellung, kein Timer, keine Trainerwerkzeuge */
const viewOnly = () => SHARED && !S.canEdit();
const lineupAttr = id => viewOnly() ? `tabindex="-1" aria-disabled="true"` : `data-lineup="${id}"`;
let SYNCED = {}; // Schlüssel → JSON des zuletzt bekannten Serverstands
function sharedState(){
  const o = {};
  Object.keys(RES).forEach(k=>o[k]=RES[k]);
  Object.keys(PEN).forEach(g=>o["pen:"+g]=PEN[g]);
  return o;
}
function pushChanges(){
  if(!SHARED || !S.canEdit()) return;
  const cur = sharedState();
  new Set([...Object.keys(cur), ...Object.keys(SYNCED)]).forEach(k=>{
    const v = cur[k] ?? null, j = JSON.stringify(v);
    if(j !== SYNCED[k]){ SYNCED[k] = j; S.push(k, v); }
  });
}
/* Serverstand übernehmen; gibt true zurück, wenn sich etwas geändert hat */
function applyRemote(state){
  let changed = false;
  state.forEach((v,k)=>{
    if(S.isPending(k)) return;
    const j = JSON.stringify(v ?? null);
    SYNCED[k] = j;
    const isPen = k.startsWith("pen:"), obj = isPen ? PEN : RES, key = isPen ? k.slice(4) : k;
    if(JSON.stringify(obj[key] ?? null) !== j){
      changed = true;
      if(v == null) delete obj[key]; else obj[key] = v;
    }
  });
  // Lokale Einträge, die der Server nicht kennt: mit Berechtigung hochladen, sonst verwerfen
  if(!S.canEdit()){
    Object.keys(sharedState()).forEach(k=>{
      if(state.has(k) || S.isPending(k)) return;
      changed = true;
      if(k.startsWith("pen:")) delete PEN[k.slice(4)]; else delete RES[k];
    });
  }
  store(P+"_res",RES); store(P+"_pen",PEN);
  pushChanges();
  return changed;
}
if(SHARED && S.initial) applyRemote(S.initial);
const saveRes=()=>{ store(P+"_res",RES); pushChanges(); };
const saveTim=()=>store(P+"_tim",TIM);
const savePen=()=>{ store(P+"_pen",PEN); pushChanges(); };
const saveLin=()=>{ store(P+"_lin2",LIN); pushLineups(); };
let CAR = load(P+"_car");
const saveCar=()=>store(P+"_car",CAR);
let tmrMode = "blocks"; // "blocks" | "carousel"
let carSelFieldSlot = null; // optional manual target slot on court


function isGameModeLocked(gid){
  return !!(gid && RES[gid] && RES[gid].saved);
}

function getSplitObj(id){ return SPLITS.find(s=>s.id===id) || SPLITS[0]; }
function getGamePlan(gid){
  const raw = LIN[gid];
  if(!raw){ const dsp = getSplitObj(DEFAULT_SPLIT_ID); return { split: dsp.id, blocks: Array.from({length:dsp.mins.length}, ()=>({})) }; }
  const sp = getSplitObj(raw.split);
  const blocks = Array.from({length:sp.mins.length}, (_,i)=> Object.assign({}, (raw.blocks && raw.blocks[i]) || {}));
  return { split: sp.id, blocks };
}

/* Theme Toggle */
const themeBtn = document.getElementById("themeBtn");
function applyTheme(t){
  if(t) document.documentElement.setAttribute("data-theme",t);
  else document.documentElement.removeAttribute("data-theme");
  const isDark = document.documentElement.getAttribute("data-theme")==="dark" ||
    (!document.documentElement.getAttribute("data-theme") && matchMedia("(prefers-color-scheme:dark)").matches);
  if(themeBtn) themeBtn.textContent = isDark ? "☀️" : "🌙";
}
applyTheme(localStorage.getItem(P+"_theme"));
if(themeBtn) themeBtn.onclick = ()=>{
  const curDark = document.documentElement.getAttribute("data-theme")==="dark" ||
    (!document.documentElement.getAttribute("data-theme") && matchMedia("(prefers-color-scheme:dark)").matches);
  const next = curDark ? "light" : "dark";
  localStorage.setItem(P+"_theme", next);
  applyTheme(next);
};


let LANG = localStorage.getItem(P+"_lang") || "de";
const I18N = {
  de: {
    subHeader: "Srey On Hallencup 2026 · Junioren F (Jg. 2018/2019)",
    backLink: "Alle Turniere",
    officialLink: "Turnierseite",
    planBtn: "📍 Plan",
    tabTeam: "Pumas & Wechsel",
    tabAll: "Alle Spiele",
    tabTable: "Tabelle",
    rulesTitle: "Coach-Spickzettel · Reglement 2026",
    rule1H: "Spielzeit, Besetzung & Farben (1.2–1.7, 2.1)",
    rule1B: "12 Min. Spielzeit · 6 Feldspieler + 1 Torwart (Futsal-Ball, Jg. 2018/2019, max. 12 Medaillen/Team). Erstgenanntes Team hat Anstoss & spielt Richtung Kletterwand. Bei gleichen Farben trägt das zweitgenannte Team Überzieher (neben dem Tor).",
    rule2H: "Spielregeln & Strafraum (2.2)",
    rule2B: "Kein Abseits; fliegende Wechsel in der eigenen Platzhälfte. Alle Freistösse indirekt (5 m Abstand bei Freistoss & Abstoss). Torabstoss/-abwurf zwingend mit der Hand (muss vor Mittellinie Boden, Wand oder Spieler berühren, sonst Freistoss auf Mittellinie). Gelbe Linie = Strafraum; Rückpassregel bei F-Junioren aufgehoben; Hallendecke = indirekter Freistoss.",
    rule3H: "Strafen & K.o.-Verlängerung (3.1–3.4, 4.1)",
    rule3B: "Gelbe Karte (grobes Spiel, Reklamieren, Unsportlichkeit) = 2-Minuten-Strafe (bei Gegentor darf Spieler sofort wieder mitspielen). Nach den Gruppenspielen bei Gleichstand immer 5 Min. Verlängerung, danach Penaltyschiessen.",
    rule4H: "Halle & Gastrobereich (1.5, 6.1–7.2)",
    rule4B: "Nur nicht abfärbende Hallenschuhe (auch Trainer/Betreuer!). In der Halle nur die 2 spielenden Teams; kein Ballspielen in Gängen/Garderoben; Rauchverbot. Kein Konsum mitgebrachter Ess-/Trinkwaren im Gastrobereich oder auf der Tribüne (Grill-Bons an der Kasse).",
    exportBtn: "📸 Resultate für Eltern teilen",
    reportBtn: "📊 Turnier-Fakten & Einsatzzeiten (Coach-Report)",
    resetAllBtn: "Alle Test-Daten zurücksetzen",
    mapTitle: "Hallenplan Srey On Hallencup",
    mapSub: "Junioren F: 6 Feldspieler + 1 Torwart · gelbe Strafraumlinie",
    mapCap: "Erstgenanntes Team hat Anstoss und spielt immer in Richtung Kletterwand.",
    hallTitle: "Sporthalle · Kletterwand (Spielrichtung 1. Team)",
    tribune: "Zuschauertribüne (Zutritt Halle nur für spielende Teams)",
    jury: "Turnierleitung",
    field: "Feld",
    slotLw: "Sturm L",
    slotCf: "Sturm M",
    slotRw: "Sturm R",
    slotLd: "Abwehr L",
    slotCd: "Abwehr M",
    slotRd: "Abwehr R",
    slotGk: "Torwart",
    minUnit: "Min",
    group: "Gruppe",
    rank: "Rang",
    prov: "prov.",
    hintHome: "🟢 Anstoss · Kletterwand",
    hintAway: "🦺 Überzieher · Tribüne",
    schedTitle: "Spielplan",
    pauseFinal: "K.o.-Runde · Danach",
    pauseAll: "Halbfinals & Finalspiele",
    definitive: "definitiv",
    provisionalRank: "provisorisch Rang",
    timerGoals: "Timer & Tore",
    saved: "gespeichert",
    live: "Läuft",
    next: "Nächstes",
    cdNextIn: "Nächstes Spiel in",
    cdReadySoon: "Bereitmachen · Anpfiff in",
    cdLiveNow: "Spiel läuft gerade",
    cdDoneAll: "Alle Spiele abgeschlossen",
    cdStartsAt: "Anpfiff",
    noLineup: "Noch keine Wechselblöcke geplant",
    noStartLineup: "Noch keine Startaufstellung geplant",
    benchReadyLbl: "Bereit auf der Bank",
    editBlocks: "✏️ Blöcke",
    planBlocks: "📋 Planen",
    planMatchBtn: "📋 Aufstellung planen",
    editLineupBtn: "✏️ Aufstellung bearbeiten",
    openPlanBtn: "📋 Planung",
    clockSuffix: " Uhr",
    gameNr: "Spiel",
    nrShort: "Nr.",
    doneOf: "abgeschlossen",
    of6: "von 6 Spielen",
    thTeam: "Team",
    thSp: "Sp",
    thW: "S",
    thD: "U",
    thL: "N",
    thGoals: "Tore",
    thGd: "TD",
    thPts: "Pkt",
    penTie: "Gleichstand: 5 Min. Verlängerung / Penaltyschiessen entscheidet!",
    penReset: "Entscheid Gruppe",
    penResetSuffix: "zurücksetzen",
    finalStandings: "Schlussrangliste",
    placement: "Platzierung",
    stillOpen: "noch offen",
    dirTribune: "⬆️ Spielrichtung: Kletterwand",
    dirWall: "⬆️ Spielrichtung: Tribüne (Gegenseite)",
    block: "Block",
    soFar: "Bisher",
    squadHead: "Kader · Bisher gespielt (wenigste zuerst)",
    fairDist: "✨ Fair verteilen",
    likePrev: "Wie",
    savePlan: "Wechselplan speichern",
    clearBlock: "Block leeren",
    swipeHint: "👈👉 Wischen für nächstes Spiel",
    editBtn: "✏️ Bearbeiten",
    of10: "von 12:00",
    start: "Start",
    pause: "Pause",
    resume: "Weiter",
    reset: "Reset",
    modeBlocks: "📋 Blöcke",
    modeCar: "🔄 Karussell (fliegend)",
    onField5: "Auf dem Feld (7)",
    subOut: "Raus",
    gkLbl: "Torwart",
    inGoal: "Im Tor",
    totalShort: "Total",
    selectedOut: "Ausgewählt · raus",
    nextOut: "Als Nächster raus",
    benchQueue: "Bank (1 Ersatz)",
    tapSubIn: "Tippen = Sofort rein",
    subIn: "Rein",
    benchShort: "Bank",
    nowBadge: "JETZT",
    readyBadge: "BEREIT!",
    timeUp: "12:00 Spielzeit erreicht!",
    subNow: "🔄 JETZT WECHSELN",
    subSoon: "⏳ Wechsel in",
    subSoonEnd: "s bereitmachen!",
    blockOf: "von",
    stateSaved: "Gespeichertes Resultat · Änderungen unten übernehmen",
    stateDraft: "Live-Zwischenstand · noch nicht gespeichert",
    stateNew: "Tore antippen & am Ende speichern",
    penPickQ: "Unentschieden nach 12 Min.: 5 Min. Verlängerung & Penalty – Wer gewinnt?",
    plusGoal: "+1 Tor",
    saveRes: "Resultat speichern",
    delRes: "Resultat löschen",
    askResetTimer: "Timer auf 00:00 zurücksetzen?",
    askResetBtn: "Zurücksetzen",
    askDelRes: "Resultat für dieses Spiel löschen?",
    askDelBtn: "Löschen",
    askResetAll: "Alle Resultate, Timer und Wechselpläne löschen?",
    askResetAllBtn: "Alles löschen",
    cancel: "Abbrechen",
    shareTitle: "Resultate für Eltern",
    creatingImg: "Bild wird erstellt …",
    shareImgBtn: "📲 Bild direkt teilen (WhatsApp & Co.)",
    dlImgBtn: "💾 Bild herunterladen",
    copyWaBtn: "📋 Als kompakten WhatsApp-Text kopieren",
    shareTip: "Tipp: Auf dem Handy kannst du das Bild auch direkt lange drücken & sichern.",
    copiedWa: "✅ Text kopiert – jetzt einfach in WhatsApp einfügen!",
    copyErr: "Kopieren nicht möglich – bitte Bild teilen.",
    repTitle: "Turnier-Fakten & Report",
    repSub: "Alle Resultate, Tabelle & Einsatzzeiten pro Spieler",
    repCreating: "Report wird erstellt …",
    repShareBtn: "📲 Report-Bild teilen / sichern",
    repDlBtn: "💾 Report-Bild herunterladen",
    repTxtBtn: "📋 Text kopieren",
    repCsvBtn: "📑 Excel / CSV",
    repTip: "Enthält alle Resultate, Tabelle & Minuten (Feld/Torwart) pro Spieler.",
    repCopied: "✅ Komplettes Turnier-Protokoll in die Zwischenablage kopiert!",
    repCopyErr: "Kopieren nicht möglich.",
    subModeLbl: "Wechsel-Modus",
    modeTeamBlocks: "📋 Teamblöcke",
    modeRolling: "🔄 Fliegend",
    startLineupTitle: "Startaufstellung (Fliegend)",
    carSchedLbl: "Auswechslungs-Vorschlag (Takt)",
    carSchedActive: "Alarm-Rhythmus",
    carSchedNone: "Manuell (ohne Takt-Alarm)",
    coachTitle: "Trainereinstellung",
    coachSub: "Wechsel-Modus, Rhythmus & Signal für deine Mannschaft",
    csetMode: "1. Wechsel-Art",
    csetSplit: "2. Standard-Blöcke (Teamblöcke)",
    csetCar: "3. Wechsel-Rhythmus (Fliegend)",
    csetWarn: "4. Vorwarnzeit vor Wechsel",
    csetVib: "5. Vibration / Signal",
    csetLang: "6. Sprache / Language",
    csetTheme: "7. Darstellung (Hell / Dunkel)",
    csetDone: "Einstellungen gespeichert"
  },
  en: {
    subHeader: "Srey On Hallencup 2026 · Junior F (2018/2019)",
    backLink: "All tournaments",
    officialLink: "Tournament website",
    planBtn: "📍 Map",
    tabTeam: "Pumas & Shifts",
    tabAll: "All Games",
    tabTable: "Standings",
    rulesTitle: "Coach Cheat Sheet · 2026 Rules",
    rule1H: "Match Time, Lineup & Colors (1.2–1.7, 2.1)",
    rule1B: "12 min match time · 6 outfield players + 1 GK (futsal ball, born 2018/2019, max. 12 medals/team). First-listed team kicks off & attacks toward the climbing wall. Second-listed team wears bibs (next to goal) on color clash.",
    rule2H: "Game Rules & Penalty Area (2.2)",
    rule2B: "No offside; rolling subs inside own half. All free kicks indirect (5 m distance on free kicks & goal throws). Goal clearance must be thrown by hand (must touch floor, wall, or player before halfway, else free kick on halfway). Yellow line = penalty box; backpass rule waived for Junior F; ceiling hit = indirect free kick.",
    rule3H: "Penalties & Knockout Extra Time (3.1–3.4, 4.1)",
    rule3B: "Yellow card (foul play, dissent, unsporting behavior) = 2-min suspension (player returns immediately if opponent scores). After group stage, ties go to 5 min extra time followed by penalty shootout.",
    rule4H: "Hall & Gastro Rules (1.5, 6.1–7.2)",
    rule4B: "Non-marking indoor shoes only (coaches/staff too!). Only the 2 playing teams allowed inside the hall; no ball play in corridors/locker rooms; no smoking. No outside food/drinks in gastro area or stands (grill vouchers at cash desk).",
    exportBtn: "📸 Share Results with Parents",
    reportBtn: "📊 Tournament Facts & Playing Time (Coach Report)",
    resetAllBtn: "Reset all test data",
    mapTitle: "Srey On Hallencup Court Map",
    mapSub: "Junior F: 6 outfield + 1 GK · Yellow penalty area line",
    mapCap: "First-listed team kicks off and always attacks toward the climbing wall.",
    hallTitle: "Climbing Wall (Attacking Direction 1st Team)",
    tribune: "Spectator Stands (Hall entry only for playing teams)",
    jury: "Tournament Desk",
    field: "Pitch",
    slotLw: "Fwd L",
    slotCf: "Fwd C",
    slotRw: "Fwd R",
    slotLd: "Def L",
    slotCd: "Def C",
    slotRd: "Def R",
    slotGk: "Goalie",
    minUnit: "min",
    group: "Group",
    rank: "Rank",
    prov: "prov.",
    hintHome: "🟢 Kick-off · Toward climbing wall",
    hintAway: "🦺 Bibs (by goal) · Toward stands",
    schedTitle: "Schedule",
    pauseFinal: "Knockout Stage · Next:",
    pauseAll: "Semifinals & Placement Matches",
    definitive: "confirmed",
    provisionalRank: "provisional Rank",
    timerGoals: "Timer & Score",
    saved: "saved",
    live: "Live",
    next: "Next",
    cdNextIn: "Next match in",
    cdReadySoon: "Get ready · Kick-off in",
    cdLiveNow: "Match live now",
    cdDoneAll: "All matches completed",
    cdStartsAt: "Kick-off",
    noLineup: "No shift blocks planned yet",
    noStartLineup: "No starting lineup planned yet",
    benchReadyLbl: "Ready on bench",
    editBlocks: "✏️ Shifts",
    planBlocks: "📋 Plan",
    planMatchBtn: "📋 Plan Lineup",
    editLineupBtn: "✏️ Edit Lineup",
    openPlanBtn: "📋 Lineup & Plan",
    clockSuffix: "",
    gameNr: "Match",
    nrShort: "No.",
    doneOf: "completed",
    of6: "of 6 matches",
    thTeam: "Team",
    thSp: "P",
    thW: "W",
    thD: "D",
    thL: "L",
    thGoals: "Goals",
    thGd: "GD",
    thPts: "Pts",
    penTie: "Tied: 5 min extra time / penalty shootout decides!",
    penReset: "Reset tiebreaker Group",
    penResetSuffix: "",
    finalStandings: "Final Standings",
    placement: "Placement",
    stillOpen: "TBD",
    dirTribune: "⬆️ Attacking: Climbing Wall",
    dirWall: "⬆️ Attacking: Spectator Stands",
    block: "Block",
    soFar: "Played",
    squadHead: "Squad · Played so far (least first)",
    fairDist: "✨ Fair Split",
    likePrev: "Copy",
    savePlan: "Save Shift Plan",
    clearBlock: "Clear Block",
    swipeHint: "👈👉 Swipe for next match",
    editBtn: "✏️ Edit",
    of10: "of 12:00",
    start: "Start",
    pause: "Pause",
    resume: "Resume",
    reset: "Reset",
    modeBlocks: "📋 Blocks",
    modeCar: "🔄 Carousel (Rolling)",
    onField5: "On Pitch (7)",
    subOut: "Sub out",
    gkLbl: "Goalie",
    inGoal: "In goal",
    totalShort: "Total",
    selectedOut: "Selected · sub out",
    nextOut: "Next to sub out",
    benchQueue: "Bench (1 Sub)",
    tapSubIn: "Tap = Sub in now",
    subIn: "Sub in",
    benchShort: "Bench",
    nowBadge: "NOW",
    readyBadge: "READY!",
    timeUp: "12:00 Full time reached!",
    subNow: "🔄 SUB NOW",
    subSoon: "⏳ Sub in",
    subSoonEnd: "s — get ready!",
    blockOf: "of",
    stateSaved: "Saved result · Tap below to update changes",
    stateDraft: "Live score · not saved yet",
    stateNew: "Tap goals & save at full time",
    penPickQ: "Draw after 12 min: 5 min extra time & penalties — Who wins?",
    plusGoal: "+1 Goal",
    saveRes: "Save Result",
    delRes: "Delete Result",
    askResetTimer: "Reset timer to 00:00?",
    askResetBtn: "Reset",
    askDelRes: "Delete result for this match?",
    askDelBtn: "Delete",
    askResetAll: "Delete all results, timers, and shift plans?",
    askResetAllBtn: "Delete All",
    cancel: "Cancel",
    shareTitle: "Share Results with Parents",
    creatingImg: "Creating image…",
    shareImgBtn: "📲 Share Image (WhatsApp & more)",
    dlImgBtn: "💾 Download Image",
    copyWaBtn: "📋 Copy compact WhatsApp text",
    shareTip: "Tip: On mobile you can also long-press the image to save it.",
    copiedWa: "✅ Text copied — paste directly into WhatsApp!",
    copyErr: "Could not copy — please share the image.",
    repTitle: "Tournament Facts & Report",
    repSub: "All results, standings & playing time per player",
    repCreating: "Creating report…",
    repShareBtn: "📲 Share / Save Report Image",
    repDlBtn: "💾 Download Report Image",
    repTxtBtn: "📋 Copy Text",
    repCsvBtn: "📑 Excel / CSV",
    repTip: "Includes all results, standings & minutes (field/goalie) per player.",
    repCopied: "✅ Full tournament report copied to clipboard!",
    repCopyErr: "Could not copy.",
    subModeLbl: "Sub Mode",
    modeTeamBlocks: "📋 Team Blocks",
    modeRolling: "🔄 Rolling",
    startLineupTitle: "Starting Lineup (Rolling)",
    carSchedLbl: "Sub Schedule Proposal",
    carSchedActive: "Alert Interval",
    carSchedNone: "Manual (no interval alert)",
    coachTitle: "Coach Settings",
    coachSub: "Sub mode, interval & alert preferences for your squad",
    csetMode: "1. Substitution Style",
    csetSplit: "2. Default Blocks (Team Blocks)",
    csetCar: "3. Rolling Sub Interval",
    csetWarn: "4. Pre-Sub Warning",
    csetVib: "5. Vibration / Alert",
    csetLang: "6. Language / Sprache",
    csetTheme: "7. Appearance (Light / Dark)",
    csetDone: "Settings saved"
  }
};
const tr = k => (I18N[LANG] && I18N[LANG][k]) || I18N.de[k] || k;

/* Turnierspezifische Texte: generische Standardwerte, überschrieben durch die Konfiguration.
   Englisch fällt auf den deutschen Turniertext zurück, wenn keine Übersetzung erfasst ist. */
const TX = (T.config && T.config.texts) || {};
const TXDE = TX.de || {}, TXEN = TX.en || {};
const mmGame = `${GAME_MIN}:00`;
const subDefault = [T.name, DATE_DE, T.location].filter(Boolean).join(" · ");
const GENERIC = {
  de: {
    subHeader: subDefault, tabTeam: `${TEAM_SHORT} & Wechsel`, rulesTitle: "Coach-Spickzettel · Reglement",
    mapTitle: "Hallenplan", mapSub: `${T.category ? T.category + " · " : ""}${FORMAT}`, mapCap: "",
    hallTitle: "", tribune: "Zuschauertribüne", jury: "Turnierleitung",
    hintHome: "🟢 Erstgenannt · Anstoss", hintAway: "🦺 Zweitgenannt · Überzieher",
    dirTribune: "⬆️ Spielrichtung: erstgenanntes Team", dirWall: "⬆️ Spielrichtung: zweitgenanntes Team",
    pauseFinal: "K.o.-Runde ·", pauseAll: "K.o.- & Finalspiele",
    benchReadyLbl: "Bereit auf der Bank", penTie: "Gleichstand nach allen Kriterien: Penaltyschiessen entscheidet!",
    of10: `von ${mmGame}`, onField5: `Auf dem Feld (${SLOTS.length})`, benchQueue: "Bank-Warteschlange", timeUp: `${mmGame} Spielzeit erreicht!`
  },
  en: {
    subHeader: [T.name, TOURNEY_DAY.toLocaleDateString("en-GB",{weekday:"short",day:"numeric",month:"short",year:"numeric"}), T.location].filter(Boolean).join(" · "),
    tabTeam: `${TEAM_SHORT} & Shifts`, rulesTitle: "Coach Cheat Sheet · Rules",
    mapTitle: "Court Map", mapSub: `${T.category ? T.category + " · " : ""}${FORMAT}`, mapCap: "",
    hallTitle: "", tribune: "Spectator Stands", jury: "Tournament Desk",
    hintHome: "🟢 Listed first · Kick-off", hintAway: "🦺 Listed second · Bibs",
    dirTribune: "⬆️ Attacking: first-listed team", dirWall: "⬆️ Attacking: second-listed team",
    pauseFinal: "Knockout Stage ·", pauseAll: "Knockout & Placement Matches",
    benchReadyLbl: "Ready on bench", penTie: "Tied on all tiebreakers: Penalty shootout decides!",
    of10: `of ${mmGame}`, onField5: `On Pitch (${SLOTS.length})`, benchQueue: "Bench Queue", timeUp: `${mmGame} Full time reached!`
  }
};
/* Konfigurations-Feld → I18N-Schlüssel */
const TX_KEYS = { subHeader:"subHeader", rulesTitle:"rulesTitle", mapTitle:"mapTitle", mapSub:"mapSub", mapCaption:"mapCap",
  hallTop:"hallTitle", hallBottom:"tribune", jury:"jury", hintHome:"hintHome", hintAway:"hintAway",
  dirHome:"dirTribune", dirAway:"dirWall", penTie:"penTie", pauseFinal:"pauseFinal", pauseAll:"pauseAll" };
["de","en"].forEach(lang=>{
  Object.assign(I18N[lang], GENERIC[lang]);
  for(const [cfgKey, i18nKey] of Object.entries(TX_KEYS)){
    const v = lang==="en" ? (TXEN[cfgKey] || TXDE[cfgKey]) : TXDE[cfgKey];
    if(v) I18N[lang][i18nKey] = v;
  }
});
function rulesList(){
  const en = (TXEN.rules || []).filter(r=>r && (r.title || r.body));
  const de = (TXDE.rules || []).filter(r=>r && (r.title || r.body));
  return LANG==="en" && en.length ? en : de;
}
function gameLabel(g){
  if(g.grp) return `${tr("gameNr")} ${g.nr}`;
  if(LANG==="en" && g.labelEn) return g.labelEn;
  return g.label;
}
function slotLabel(s){
  const m = {lw:"slotLw", cf:"slotCf", rw:"slotRw", ld:"slotLd", cd:"slotCd", rd:"slotRd", gk:"slotGk"};
  return tr(m[s.id]) || s.label;
}
function splitLabel(sp){
  return sp.label.replace("Min", tr("minUnit"));
}

const langBtn = document.getElementById("langBtn");
function applyLang(){
  document.documentElement.lang = LANG === "en" ? "en" : "de-CH";
  if(langBtn) langBtn.textContent = LANG === "en" ? "DE" : "EN";
  document.querySelector(".brand p").textContent = tr("subHeader");
  const backLbl = document.getElementById("backLbl");
  if(backLbl) backLbl.textContent = tr("backLink");
  const offLbl = document.getElementById("officialLbl");
  if(offLbl) offLbl.textContent = tr("officialLink");
  const nTeam = document.getElementById("navTeamLbl");
  if(nTeam) nTeam.textContent = TEAM_SHORT;
  const nAll = document.getElementById("navAllLbl");
  if(nAll) nAll.textContent = tr("tabAll");
  const nTab = document.getElementById("navTableLbl");
  if(nTab) nTab.textContent = tr("tabTable");
  const nMore = document.getElementById("navMoreLbl");
  if(nMore) nMore.textContent = LANG === "en" ? "More" : "Mehr";
  const mH2 = document.querySelector("#mapdlg h2");
  if(mH2) mH2.textContent = tr("mapTitle");
  const mSub = document.querySelector("#mapdlg .modal-sub");
  if(mSub) mSub.textContent = tr("mapSub");
  const mCap = document.querySelector("#mapdlg .caption");
  if(mCap) mCap.textContent = tr("mapCap");
  const askNo = document.getElementById("askNo");
  if(askNo) askNo.textContent = tr("cancel");
  const hallTxt = document.getElementById("svgHallTxt");
  if(hallTxt) hallTxt.textContent = tr("hallTitle");
  const tribTxt = document.getElementById("svgTribTxt");
  if(tribTxt) tribTxt.textContent = tr("tribune");
  const juryTxt = document.getElementById("svgJuryTxt");
  if(juryTxt) juryTxt.textContent = tr("jury");
  for(let n=1;n<=HALL_FIELDS;n++){
    const ft = document.getElementById("svgField"+n);
    if(ft) ft.textContent = HALL_FIELDS===1 ? `${tr("field")} 1 · ${FORMAT}` : `${tr("field")} ${n}`;
  }
}
if(langBtn) langBtn.onclick = ()=>{
  LANG = LANG === "de" ? "en" : "de";
  localStorage.setItem(P+"_lang", LANG);
  applyLang();
  renderSubModeBar();
  renderList();
};


const CAR_SCHEDULES = [
  ...D.rolling,
  {id:"free", labelDe:"Frei",       labelEn:"Manual",   mins:0, marks:[]}
];
let SUB_MODE = localStorage.getItem(P+"_sub_mode") || "blocks"; // "blocks" | "carousel"
let CAR_SCHED_ID = localStorage.getItem(P+"_car_sched") || CAR_SCHEDULES[0].id;
let CAR_GAME_SCHED = load(P+"_car_game_sched");
const saveCarGameSched = ()=>{ store(P+"_car_game_sched", CAR_GAME_SCHED); pushLineups(); };
let DEFAULT_SPLIT_ID = localStorage.getItem(P+"_def_split") || SPLITS[0].id;
let PRE_WARN_SEC = Number(localStorage.getItem(P+"_pre_warn") ?? 20);
let VIB_ENABLED = (localStorage.getItem(P+"_vib_on") ?? "1") === "1";

function findCarSchedById(id){
  if(id === "free") return {id:"free",labelDe:"Frei",labelEn:"Manual",mins:0,marks:[]};
  return CAR_SCHEDULES.find(x=>x.id===id) || CAR_SCHEDULES[0];
}
function getGameCarSchedId(gid){
  return (gid && CAR_GAME_SCHED[gid]) || CAR_SCHED_ID;
}
function isGameCarSchedOverridden(gid){
  return !!(gid && CAR_GAME_SCHED[gid] && CAR_GAME_SCHED[gid] !== CAR_SCHED_ID);
}
function getCarSched(gid){
  return findCarSchedById(getGameCarSchedId(gid));
}
function carSchedLabel(cs){ return LANG==="en" ? cs.labelEn : cs.labelDe; }

function renderSubModeBar(){}

/* Standings Logic: Sieg 3, Unentschieden 2, Niederlage 0 Punkte */
const PTS_WIN=3, PTS_DRAW=2;
function groupStats(gk,only){
  const rows={};(only||GROUPS[gk].map(k=>TEAMS[k])).forEach(n=>rows[n]={n,sp:0,w:0,d:0,l:0,gf:0,ga:0,pts:0});
  GAMES.forEach(g=>{if(g.grp!==gk||!rows[g.a]||!rows[g.b])return;const r=RES[g.id];if(!r||!r.saved)return;
    const A=rows[g.a],B=rows[g.b];A.sp++;B.sp++;A.gf+=r.a;A.ga+=r.b;B.gf+=r.b;B.ga+=r.a;
    if(r.a>r.b){A.w++;B.l++;A.pts+=PTS_WIN}else if(r.a<r.b){B.w++;A.l++;B.pts+=PTS_WIN}else{A.d++;B.d++;A.pts+=PTS_DRAW;B.pts+=PTS_DRAW}});
  return Object.values(rows);
}
const key3=r=>[r.pts,r.gf-r.ga,r.gf];
function cmp3(a,b){const x=key3(a),y=key3(b);for(let i=0;i<3;i++)if(x[i]!==y[i])return y[i]-x[i];return 0}
function clusters(arr,eq){const out=[];arr.forEach(r=>{const c=out[out.length-1];if(c&&eq(c[0],r))c.push(r);else out.push([r])});return out}
function groupDone(gk){return GAMES.filter(g=>g.grp===gk).every(g=>RES[g.id]&&RES[g.id].saved)}
function groupSaved(gk){return GAMES.filter(g=>g.grp===gk&&RES[g.id]&&RES[g.id].saved).length}
function groupTable(gk){
  const base=groupStats(gk),order=GROUPS[gk].map(k=>TEAMS[k]);
  base.sort((a,b)=>cmp3(a,b)||order.indexOf(a.n)-order.indexOf(b.n));
  let res=[],pending=[];
  clusters(base,(a,b)=>!cmp3(a,b)).forEach(cl=>{
    if(cl.length===1){res.push(cl[0]);return}
    const mini={};groupStats(gk,cl.map(r=>r.n)).forEach(m=>mini[m.n]=m);
    const sorted=[...cl].sort((a,b)=>cmp3(mini[a.n],mini[b.n])||order.indexOf(a.n)-order.indexOf(b.n));
    clusters(sorted,(a,b)=>!cmp3(mini[a.n],mini[b.n])).forEach(sub=>{
      if(sub.length===1){res.push(sub[0]);return}
      const pl=PEN[gk]||[],pi=n=>{const i=pl.indexOf(n);return i<0?99:i};
      sub.sort((a,b)=>pi(a.n)-pi(b.n)||order.indexOf(a.n)-order.indexOf(b.n));
      const open=sub.filter(r=>pi(r.n)===99);
      if(open.length>1)pending.push(open.map(r=>r.n));
      res.push(...sub);
    });
  });
  return{rows:res,pending,done:groupDone(gk),resolved:groupDone(gk)&&!pending.length};
}
function slotName(gk,pos){const t=groupTable(gk);return t.resolved?t.rows[pos-1].n:null}
function winnerSide(g){const r=RES[g.id];if(!r||!r.saved)return null;if(r.a!==r.b)return r.a>r.b?"a":"b";return r.pen||null}
function resolveSlot(s){
  if(!s) return null;
  if(s.type==="grp") return slotName(s.grp, s.pos);
  const refG = ALL.find(x=>x.id===s.gid);
  if(!refG) return null;
  const w = winnerSide(refG);
  if(!w) return null;
  const side = s.type==="winner" ? w : (w==="a" ? "b" : "a");
  return nameOf(refG, side);
}
function slotPlaceholder(s){
  if(!s) return "";
  if(s.type==="grp"){
    return LANG==="en"
      ? `${s.pos}${s.pos===1?"st":s.pos===2?"nd":s.pos===3?"rd":"th"} Group ${s.grp}`
      : `${s.pos}. Gruppe ${s.grp}`;
  }
  return LANG==="en" ? s.lblEn : s.lblDe;
}
function nameOf(g,side){if(g.grp)return g[side];const s=side==="a"?g.slotA:g.slotB;return resolveSlot(s)}
function labelOf(g,side){const n=nameOf(g,side);if(n)return n;const s=side==="a"?g.slotA:g.slotB;return slotPlaceholder(s)}
/* Weg des eigenen Teams durch die K.o.-Phase.
   Startet beim (provisorischen) Gruppenrang und folgt Sieger-/Verlierer-Verweisen.
   Solange ein Spiel nicht entschieden ist, wird der Siegerpfad angenommen. */
function koSlotIsRank(s, grp, pos){ return !!s && s.type==="grp" && s.grp===grp && s.pos===pos; }
function tigPath(){
  const t = groupTable(OWN_GROUP);
  const rank = t.rows.findIndex(r=>r.n===TIG) + 1;
  const path = [];
  let g = KO.find(k=>koSlotIsRank(k.slotA,OWN_GROUP,rank) || koSlotIsRank(k.slotB,OWN_GROUP,rank));
  let side = g ? (koSlotIsRank(g.slotA,OWN_GROUP,rank) ? "a" : "b") : null;
  let definitive = t.resolved;
  const seen = new Set();
  while(g && !seen.has(g.id)){
    seen.add(g.id);
    path.push({ g, side, definitive });
    const w = winnerSide(g);
    const type = w ? (w===side ? "winner" : "loser") : "winner";
    definitive = definitive && !!w;
    const refs = s => !!s && s.type===type && s.gid===g.id;
    const next = KO.find(k=>refs(k.slotA) || refs(k.slotB));
    if(!next) break;
    side = refs(next.slotA) ? "a" : "b";
    g = next;
  }
  return { rank, resolved: t.resolved, any: groupSaved(OWN_GROUP)>0, path };
}
function tigFinal(){
  const p = tigPath();
  const first = p.path[0] || null;
  const last = p.path[p.path.length-1] || null;
  return { ...p, sf: first ? first.g : null, g: last ? last.g : null, finResolved: !!(last && last.definitive) };
}
/* Seite des eigenen Teams in einem Spiel: "a", "b" oder null */
function mySide(g, tf){
  if(!g) return null;
  if(g.grp) return g.a===TIG ? "a" : g.b===TIG ? "b" : null;
  if(nameOf(g,"a")===TIG) return "a";
  if(nameOf(g,"b")===TIG) return "b";
  const e = (tf || tigFinal()).path.find(x=>x.g.id===g.id);
  return e ? e.side : null;
}
function isTig(g){ return mySide(g) !== null; }
function isTigSecond(g){ return mySide(g) === "b"; }
/* Abschlussrang aus dem letzten Platzierungsspiel des eigenen Teams (oder null) */
function tigFinalRank(tf){
  tf = tf || tigFinal();
  const last = tf.path[tf.path.length-1];
  if(!last || last.g.place == null) return null;
  const w = winnerSide(last.g);
  if(!w) return null;
  return w===last.side ? last.g.place : last.g.place + 1;
}
/* Anzahl Ränge in der Schlussrangliste */
const MAX_PLACE = KO.reduce((m,g)=>g.place!=null ? Math.max(m, g.place+1) : m, 0);

function tigGames(){
  const gs = GAMES.filter(g=>g.a===TIG||g.b===TIG);
  tigFinal().path.forEach(e=>gs.push(e.g));
  return gs;
}
/* Beide Teams in Spielplan-Reihenfolge (erstgenanntes zuerst), eigenes Team hervorgehoben */
function matchupHtml(g){
  const side = mySide(g);
  const name = s => s===side ? `<b class="me-name">${esc(TEAM_SHORT)}</b>` : esc(labelOf(g,s));
  return `${name("a")} <span>vs.</span> ${name("b")}`;
}
function hint(g){
  const side = mySide(g);
  if(!side) return "";
  return side==="a" ? tr("hintHome") : tr("hintAway");
}

/* Status */
function statusMap(){
  const now=new Date(),o={};
  if(now.toDateString()!==TOURNEY_DAY.toDateString()){ALL.forEach(g=>o[g.id]="none");return o}
  ALL.forEach(g=>{const s=toDate(g.t),e=new Date(s.getTime()+GAMEMS);o[g.id]=now>=e?"done":now>=s?"live":"up"});
  return o;
}

/* Timer + WakeLock */
let wakeLock = null;
async function requestWake(){
  try{if("wakeLock" in navigator && !wakeLock) wakeLock = await navigator.wakeLock.request("screen")}catch(e){}
}
function releaseWake(){
  try{if(wakeLock){wakeLock.release();wakeLock=null}}catch(e){}
}
function elapsed(id){const t=TIM[id];if(!t)return 0;return t.acc+(t.start?Date.now()-t.start:0)}
function mmss(ms){const s=Math.floor(ms/1000);return `${String(Math.floor(s/60)).padStart(2,"0")}:${String(s%60).padStart(2,"0")}`}
function shortT(ms){return mmss(Math.min(ms, GAMEMS))}

/* Lineup Preview Helper */
function lineupSummary(gid){
  const raw = LIN[gid];
  if(!raw || !raw.blocks) return null;
  const sp = getSplitObj(raw.split);
  const b0 = raw.blocks[0] || {};
  const gk = b0.gk ? `<b>${LANG==="en"?"GK":"TW"}:</b> ${esc(b0.gk)}` : "";
  const outfield = ["ld","cd","rd","lw","cf","rw"].map(k=>b0[k]).filter(Boolean).map(esc);
  const anyOther = raw.blocks.slice(1).some(b=>Object.keys(b||{}).length>0);
  if(!gk && !outfield.length && !anyOther) return null;
  const parts = [`<b>${splitLabel(sp)}:</b>`];
  if(gk) parts.push(gk);
  if(outfield.length) parts.push(outfield.join(", "));
  return parts.join(" · ");
}

/* Render Main List */
let tab = "team";
function renderList(){
  const L = document.getElementById("list"); if(!L) return;
  const st = statusMap();
  document.querySelectorAll("[data-tab]").forEach(b=>b.setAttribute("aria-selected",b.dataset.tab===tab));
  let h = "";

  if(tab==="team"){
    const tg = tigGames(), tf = tigFinal();
    const firstUp = tg.find(g=>!(RES[g.id]&&RES[g.id].saved) && st[g.id]!=="done" && st[g.id]!=="live"), anyLive = tg.some(g=>st[g.id]==="live");
    h += `<div class="sec-head"><h2>${esc(tr("schedTitle"))}</h2><span>${tr("group")} ${esc(OWN_GROUP)} · ${tr("rank")} ${tf.rank}${tf.resolved?"":" ("+tr("prov")+")"}</span></div><div class="cards">`;
    tg.forEach(g=>{
      const pi = tf.path.findIndex(e=>e.g.id===g.id);
      if(pi === 0){
        const stTxt = tf.resolved ? tr("definitive") : `${tr("provisionalRank")} ${tf.rank}`;
        h += `<div class="pause-pill">${esc(tr("pauseFinal"))} ${esc(gameLabel(g))} (${stTxt})</div>`;
      } else if(pi > 0){
        const prev = tf.path[pi-1].g;
        const stTxt = tf.path[pi].definitive ? tr("definitive") : (LANG==="en" ? `provisional (after ${gameLabel(prev)})` : `provisorisch (nach ${gameLabel(prev)})`);
        h += `<div class="pause-pill">${g.place!=null ? (LANG==="en"?"Placement Match · ":"Finalspiel · ") : (LANG==="en"?"Knockout Stage · ":"K.o.-Runde · ")}${esc(gameLabel(g))} (${stTxt})</div>`;
      }
      const s = st[g.id];
      const r = RES[g.id];
      const isFinished = !!(r && r.saved) || s === "done";
      let a="–",b="–",scls="",ssub=viewOnly()?(LANG==="en"?"Result":"Resultat"):tr("timerGoals");
      if(r){a=r.a;b=r.b;scls=r.saved?"saved":"draft";ssub=r.saved?(r.a===r.b&&r.pen?(LANG==="en"?"pens":"n. P."):tr("saved")):"live"}

      if(isFinished){
        const penTag = r && r.saved && r.a===r.b && r.pen ? " n.P." : "";
        h += `
        <div class="gcard glass done">
          <button class="gmain-done" ${lineupAttr(g.id)} ${viewOnly()?"":`title="Aufstellung ansehen"`}>
            <span class="gtime-sm">${g.t}</span>
            <span class="gopp-sm">${matchupHtml(g)}</span>
          </button>
          <div class="done-actions">
            <span class="done-score ${r&&r.saved?"":"muted"}">${a} : ${b}${penTag}</span>
            <button class="done-edit" data-score="${g.id}" aria-label="Resultat Spiel ${g.nr} anpassen" title="Resultat anpassen">✏️</button>
          </div>
        </div>`;
      } else {
        const cls = s==="live"?"live":(firstUp&&firstUp.id===g.id&&!anyLive)?"next":"";
        const chip = cls==="live"?`<span class="chip live">${tr("live")}</span>`:cls==="next"?`<span class="chip next">${tr("next")}</span>`:"";
        const tm = TIM[g.id];
        if(tm && tm.start){if(!r)scls="draft";ssub=`<span data-tm="${g.id}">${shortT(elapsed(g.id))}</span>`}
        const hasLineup = !!lineupSummary(g.id);
        h += `
        <div class="gcard glass ${cls}">
          <div class="gcard-head">
            <div class="gcard-meta">
              <span class="gtime">${g.t}</span>
              <span class="chip f${g.f}">${tr("field")} ${g.f}</span>
              ${!g.grp ? `<span class="chip">${gameLabel(g)}</span>` : ""}
              ${chip}
            </div>
            ${viewOnly() ? "" : `<button class="plan-top-btn ${hasLineup?"planned":""}" data-lineup="${g.id}">${esc(hasLineup ? tr("editLineupBtn") : tr("planMatchBtn"))}</button>`}
          </div>
          <div class="gcard-body">
            <button class="gmain" ${lineupAttr(g.id)}>
              <div class="gopp">${matchupHtml(g)}</div>
              <div class="ghint">${hint(g)}</div>
            </button>
            <button class="score-pill ${scls}" data-score="${g.id}" aria-label="${viewOnly()?"Resultat":"Torzähler & Timer"} Spiel ${g.nr}">
              ${a} : ${b}
              <small>${ssub}</small>
            </button>
          </div>
        </div>`;
      }
    });
    h += `</div>`;
  } else if(tab==="all"){
    const firstKoIdx = TIMES.findIndex(t=>KO.some(g=>g.t===t));
    TIMES.forEach((t,i)=>{
      if(i===firstKoIdx && i>0) h += `<div class="pause-pill" style="margin-bottom:16px">${esc(tr("pauseAll"))}</div>`;
      const gs = ALL.filter(g=>g.t===t), live = gs.some(g=>st[g.id]==="live");
      h += `<div class="round-grp"><h3>${t}${tr("clockSuffix")} ${live?`<span class="chip live">${tr("live").toLowerCase()}</span>`:""}</h3><div class="cards" style="gap:8px">`;
      gs.forEach(g=>{
        const mine = isTig(g), lab = g.grp?`${tr("group")} ${g.grp}`:gameLabel(g);
        const nm = s=>{const n=nameOf(g,s);return n?esc(n):`<span class="slotlbl">${labelOf(g,s)}</span>`};
        const r = RES[g.id];
        let a="–",b="–",scls="",ssub="";
        if(r){a=r.a;b=r.b;scls=r.saved?"saved":"draft";ssub=r.saved?(r.a===r.b&&r.pen?"n.P.":""):"live"}
        h += `
        <div class="mini-card glass ${mine?"mine":""}">
          <button class="mini-btn" data-score="${g.id}">
            <div class="mini-meta"><span class="chip f${g.f}">${tr("field")} ${g.f}</span><span>${tr("nrShort")} ${g.nr} · ${lab}</span></div>
            <div class="mini-teams">${nm("a")}<span class="vs">vs.</span>${nm("b")}</div>
          </button>
          <button class="score-mini ${scls}" data-score="${g.id}">${a} : ${b}${ssub?`<small>${ssub}</small>`:""}</button>
        </div>`;
      });
      h += `</div></div>`;
    });
  } else if(tab==="table"){
    h += tableHtml();
  } else {
    h += moreTabHtml();
  }

  L.innerHTML = h;
  L.querySelectorAll("[data-lineup]").forEach(b=>b.onclick=()=>openLineup(b.dataset.lineup));
  L.querySelectorAll("[data-score]").forEach(b=>b.onclick=()=>openCounter(b.dataset.score));
  L.querySelectorAll("[data-pen]").forEach(b=>b.onclick=()=>{const[gk,n]=JSON.parse(b.dataset.pen);(PEN[gk]=PEN[gk]||[]).push(n);savePen();renderList()});
  L.querySelectorAll("[data-penreset]").forEach(b=>b.onclick=()=>{delete PEN[b.dataset.penreset];savePen();renderList()});
  const mPin = document.getElementById("morePinBtn");
  if(mPin) mPin.onclick = async ()=>{
    if(S.isAdmin() || !S.pinRequired()) return;
    if(canEditRes()){
      if(await ask(LANG==="en" ? "Lock result entry on this device?" : "Resultat-Eingabe auf diesem Gerät sperren?", LANG==="en" ? "Lock" : "Sperren")){ S.lock(); renderList(); }
    } else openPinDialog(()=>renderList());
  };
  const mPlan = document.getElementById("morePlanBtn");
  if(mPlan) mPlan.onclick = ()=>mapdlg.showModal();
  const mCoach = document.getElementById("moreCoachBtn");
  if(mCoach) mCoach.onclick = ()=>{ drawCoachSettings(); coachDlg.showModal(); };
  const mExp = document.getElementById("moreExportBtn");
  if(mExp) mExp.onclick = openParentsShare;
  const mRep = document.getElementById("moreReportBtn");
  if(mRep) mRep.onclick = openCoachReport;
  const mRst = document.getElementById("moreResetBtn");
  if(mRst) mRst.onclick = resetAllTournamentData;
  renderNextCountdown();
}

function moreTabHtml(){
  return `
    <div class="sec-head"><h2>${LANG==="en"?"Coach & Info":"Coach & Infos"}</h2><span>${LANG==="en"?"Tools & Rules":"Tools & Reglement"}</span></div>
    <div class="more-grid">
      ${SHARED ? `<button type="button" class="more-card glass" id="morePinBtn">
        <div class="more-card-left">
          <div class="more-ico">${canEditRes() ? "🔓" : "🔒"}</div>
          <div>
            <b>${LANG==="en" ? "Coach mode" : "Trainer-Modus"}</b>
            <span>${S.isAdmin() ? (LANG==="en" ? "Unlocked as admin" : "Freigeschaltet als Admin")
              : !S.pinRequired() ? (LANG==="en" ? "No PIN set · everyone with the link can edit" : "Kein PIN gesetzt · alle mit dem Link können bearbeiten")
              : canEditRes() ? (LANG==="en" ? "Unlocked on this device · tap to lock" : "Auf diesem Gerät freigeschaltet · Tippen zum Sperren")
              : (LANG==="en" ? "View only · enter the coach PIN for lineups and results" : "Nur ansehen · mit Trainer-PIN Aufstellungen und Resultate")}</span>
          </div>
        </div>
        <span class="more-chev">›</span>
      </button>` : ""}
      <button type="button" class="more-card glass" id="morePlanBtn">
        <div class="more-card-left">
          <div class="more-ico">📍</div>
          <div>
            <b>${esc(tr("mapTitle"))}</b>
            <span>${esc(tr("mapSub"))}</span>
          </div>
        </div>
        <span class="more-chev">›</span>
      </button>

      ${viewOnly() ? "" : `<button type="button" class="more-card glass" id="moreCoachBtn">
        <div class="more-card-left">
          <div class="more-ico">⚙️</div>
          <div>
            <b>${esc(tr("coachTitle"))}</b>
            <span>${esc(tr("coachSub"))}</span>
          </div>
        </div>
        <span class="more-chev">›</span>
      </button>`}

      <button type="button" class="more-card glass" id="moreExportBtn">
        <div class="more-card-left">
          <div class="more-ico">📸</div>
          <div>
            <b>${esc(tr("shareTitle"))}</b>
            <span>${LANG==="en"?"Create image or WhatsApp summary":"Bild oder WhatsApp-Text für Eltern"}</span>
          </div>
        </div>
        <span class="more-chev">›</span>
      </button>

      ${viewOnly() ? "" : `<button type="button" class="more-card glass" id="moreReportBtn">
        <div class="more-card-left">
          <div class="more-ico">📊</div>
          <div>
            <b>${esc(tr("repTitle"))}</b>
            <span>${esc(tr("repSub"))}</span>
          </div>
        </div>
        <span class="more-chev">›</span>
      </button>`}

      ${SHARED && !viewOnly() ? `<a class="more-card glass" id="moreAdminLink" href="./?admin&edit=${encodeURIComponent(T.slug)}">
        <div class="more-card-left">
          <div class="more-ico">🛠️</div>
          <div>
            <b>${LANG==="en" ? "Edit tournament" : "Turnier bearbeiten"}</b>
            <span>${S.isAdmin() ? (LANG==="en" ? "Open in the admin" : "Im Admin öffnen") : (LANG==="en" ? "Admin login required" : "Admin-Login nötig")}</span>
          </div>
        </div>
        <span class="more-chev">›</span>
      </a>` : ""}

      ${rulesList().length ? `<div class="rules-inline glass">
        <h3>📋 ${esc(tr("rulesTitle"))}</h3>
        <div class="rule-grid">
          ${rulesList().map(r=>`<div class="rule-item"><b>${esc(r.title)}</b>${esc(r.body)}</div>`).join("")}
        </div>
      </div>` : ""}

      <button type="button" class="subtle-reset" id="moreResetBtn" style="margin-top:6px">${esc(tr("resetAllBtn"))}</button>
    </div>
  `;
}

function tableHtml(){
  let h = "";
  Object.keys(GROUPS).forEach(gk=>{
    const t = groupTable(gk), n = groupSaved(gk), total = GAMES.filter(g=>g.grp===gk).length;
    h += `<div class="sec-head"><h2>${tr("group")} ${esc(gk)}</h2><span>${t.done?tr("doneOf"):`${n} ${tr("of6").replace("6", total)}`}</span></div>
    <div class="tbl-card glass"><table class="tbl"><thead><tr><th></th><th class="tn">${tr("thTeam")}</th><th>${tr("thSp")}</th><th>${tr("thW")}</th><th>${tr("thD")}</th><th>${tr("thL")}</th><th>${tr("thGoals")}</th><th>${tr("thGd")}</th><th>${tr("thPts")}</th></tr></thead><tbody>`;
    t.rows.forEach((r,i)=>{
      const d = r.gf-r.ga;
      h += `<tr class="${r.n===TIG?"me":""}"><td class="rk">${i+1}.</td><td class="tn">${esc(r.n)}</td><td>${r.sp}</td><td>${r.w}</td><td>${r.d}</td><td>${r.l}</td><td>${r.gf}:${r.ga}</td><td>${d>0?"+"+d:d}</td><td class="pk">${r.pts}</td></tr>`;
    });
    h += `</tbody></table>`;
    if(t.done && t.pending.length && !canEditRes()){
      h += `<div class="penbox"><b>${tr("penTie")}</b><p class="ro-note">${esc(roNote())}</p></div>`;
    } else if(t.done && t.pending.length){
      t.pending.forEach(p=>{
        h += `<div class="penbox"><b>${tr("penTie")}</b><div class="penbtns">${p.map(n=>`<button data-pen='${esc(JSON.stringify([gk,n]))}'>${esc(n)}</button>`).join("")}</div></div>`;
      });
    }
    if(PEN[gk] && PEN[gk].length && canEditRes()){
      h += `<button class="subtle-reset" data-penreset="${esc(gk)}">${tr("penReset")} ${esc(gk)} ${tr("penResetSuffix")}</button>`;
    }
    h += `</div>`;
  });

  if(!MAX_PLACE) return h;
  h += `<div class="sec-head"><h2>${tr("finalStandings")}</h2><span>${tr("placement")}</span></div><div class="rnk-card glass"><ol class="rnk">`;
  const fin = {};
  KO.filter(g=>g.place!=null).forEach(g=>{
    const w = winnerSide(g), a = nameOf(g,"a"), b = nameOf(g,"b");
    fin[g.place] = w&&a&&b ? (w==="a"?a:b) : null;
    fin[g.place+1] = w&&a&&b ? (w==="a"?b:a) : null;
  });
  for(let i=1;i<=MAX_PLACE;i++){
    const n = fin[i];
    h += `<li class="${n===TIG?"me":""}"><b>${i}.</b><span>${n?esc(n):`<span class="m">${tr("stillOpen")}</span>`}</span></li>`;
  }
  return h + `</ol></div>`;
}

/* =========================================================
   WECHSELBLÖCKE & STARTAUFSTELLUNG
   ========================================================= */
const lineupDlg = document.getElementById("lineupDlg");
let lg = null;
let draftPlan = null; // { split: "5-5", blocks: [{...}, {...}] }
let activeBlock = 0;
let selPlayer = null;
let dragPayload = null;
let isEditingLineup = false;

function gameMinutesMap(plan){
  const sp = getSplitObj(plan.split);
  const mins = {};
  SQUAD.forEach(p=>mins[p]=0);
  plan.blocks.forEach((blk, idx)=>{
    const dur = sp.mins[idx] || 0;
    const seen = new Set(Object.values(blk||{}));
    seen.forEach(p=>{ if(mins[p]!=null) mins[p] += dur; });
  });
  return mins;
}

function tourneyMinutesMap(excludeGid){
  const mins = {};
  SQUAD.forEach(p=>mins[p]=0);
  const gids = new Set([...Object.keys(LIN), ...Object.keys(CAR)]);
  gids.forEach(gid=>{
    if(gid===excludeGid) return;
    const c = CAR[gid];
    if(c && (c.lastTickMs || 0) > 0){
      SQUAD.forEach(p=>{
        const ms = (c.fieldMs && c.fieldMs[p] || 0) + (c.gkMs && c.gkMs[p] || 0);
        mins[p] += Math.round(ms / 60000);
      });
      return;
    }
    const pl = getGamePlan(gid);
    const gm = gameMinutesMap(pl);
    SQUAD.forEach(p=>mins[p] += gm[p]);
  });
  return mins;
}

function tourneyGkStatsMap(excludeGid){
  const stats = {};
  SQUAD.forEach(p => stats[p] = { count: 0, gkMins: 0, fieldMins: 0 });
  const gids = new Set([...Object.keys(LIN), ...Object.keys(CAR)]);
  gids.forEach(gid => {
    if(gid === excludeGid) return;
    const c = CAR[gid];
    if(c && (c.lastTickMs || 0) > 0){
      SQUAD.forEach(p=>{
        const gMin = Math.round((c.gkMs && c.gkMs[p] || 0) / 60000);
        const fMin = Math.round((c.fieldMs && c.fieldMs[p] || 0) / 60000);
        if(gMin > 0) stats[p].count++;
        stats[p].gkMins += gMin;
        stats[p].fieldMins += fMin;
      });
      return;
    }
    const pl = getGamePlan(gid);
    const sp = getSplitObj(pl.split);
    pl.blocks.forEach((blk, idx) => {
      const dur = sp.mins[idx] || 0;
      if(!blk) return;
      Object.entries(blk).forEach(([slotId, p]) => {
        if(!stats[p]) return;
        if(slotId === "gk"){
          stats[p].count++;
          stats[p].gkMins += dur;
        } else {
          stats[p].fieldMins += dur;
        }
      });
    });
  });
  return stats;
}

function tourneyGkMinutesMap(excludeGid){
  const st = tourneyGkStatsMap(excludeGid);
  const out = {};
  SQUAD.forEach(p => out[p] = st[p].gkMins);
  return out;
}

/* Build a 5-player block object:
   - Never puts a 3-min-only player (forbiddenGkSet) in goal
   - Prioritizes players with 0 GK shifts so all 11 kids play GK once
   - When someone plays GK a 2nd time, picks the player with the MOST outfield minutes so far */
function buildBlockLineup(fivePlayers, gkStats, forbiddenGkSet, avoidGk=null){
  let candidates = fivePlayers.filter(p => !forbiddenGkSet.has(p));
  if(!candidates.length) candidates = [...fivePlayers];
  candidates.sort((a,b) => {
    const sa = gkStats[a] || {count:0, gkMins:0, fieldMins:0};
    const sb = gkStats[b] || {count:0, gkMins:0, fieldMins:0};
    // 1. Fewer GK shifts first (0 before 1, 1 before 2)
    if(sa.count !== sb.count) return sa.count - sb.count;
    // 2. Avoid same GK twice in the same match if possible
    if(avoidGk && a === avoidGk) return 1;
    if(avoidGk && b === avoidGk) return -1;
    // 3. Prefer player with MORE outfield minutes so far (compensates for being in goal!)
    if(sb.fieldMins !== sa.fieldMins) return sb.fieldMins - sa.fieldMins;
    // 4. Fewer GK minutes
    if(sa.gkMins !== sb.gkMins) return sa.gkMins - sb.gkMins;
    return Math.random() - 0.5;
  });
  const gk = candidates[0];
  const outfield = fivePlayers.filter(p => p !== gk);
  const blk = { gk };
  FILL_ORDER.forEach((id, i) => { if(outfield[i]) blk[id] = outfield[i]; });
  return blk;
}

function persistDraftPlan(){
  if(!lg || !draftPlan) return;
  const hasAny = draftPlan.blocks.some(b=>Object.keys(b).length>0);
  if(hasAny) LIN[lg.id] = draftPlan;
  else delete LIN[lg.id];
  saveLin();
}

let isAnimatingLineup = false;
function switchLineupGame(delta, animated=true){
  if(isAnimatingLineup) return;
  const tg = tigGames();
  const idx = tg.findIndex(x=>x.id===lg.id);
  const nextIdx = idx + delta;
  const body = document.getElementById("lineupBody");
  if(!body) return;
  if(nextIdx < 0 || nextIdx >= tg.length){
    if(body){
      body.style.transition = "transform .28s cubic-bezier(.22,1.2,.36,1), opacity .2s";
      body.style.transform = "translate3d(0,0,0) rotate(0deg)";
      body.style.opacity = "1";
    }
    return;
  }
  if(isEditingLineup) persistDraftPlan();

  const applyNext = () => {
    const nextG = tg[nextIdx];
    lg = nextG;
    draftPlan = getGamePlan(nextG.id);
    activeBlock = 0;
    selPlayer = null;
    const hasPlan = draftPlan.blocks.some(b=>Object.keys(b).length>0);
    isEditingLineup = !hasPlan;
    drawLineup();
  };

  if(!animated || !body){
    applyNext();
    return;
  }

  isAnimatingLineup = true;
  const outX = delta > 0 ? -115 : 115;
  const outRot = delta > 0 ? -2.2 : 2.2;
  body.style.transition = "transform .18s cubic-bezier(.4,0,1,1), opacity .16s ease-out";
  body.style.transform = `translate3d(${outX}%,0,0) rotate(${outRot}deg)`;
  body.style.opacity = "0";

  setTimeout(() => {
    applyNext();
    const inX = delta > 0 ? 65 : -65;
    body.style.transition = "none";
    body.style.transform = `translate3d(${inX}%,0,0)`;
    body.style.opacity = "0.2";
    void body.offsetWidth;
    body.style.transition = "transform .26s cubic-bezier(.16,1,.3,1), opacity .22s ease-out";
    body.style.transform = "translate3d(0,0,0) rotate(0deg)";
    body.style.opacity = "1";
    setTimeout(() => {
      body.style.transition = "";
      body.style.transform = "";
      body.style.opacity = "";
      isAnimatingLineup = false;
    }, 270);
  }, 175);
}

let PLAN_GAME_MODE = load(P+"_plan_game_mode");
const savePlanGameMode = ()=>{ store(P+"_plan_game_mode", PLAN_GAME_MODE); pushLineups(); };

/* Geteilte Aufstellungen (nur Trainer-Modus, siehe sync.ts): pro Spiel "lin:<id>" (Aufstellung),
   "mode:<id>" (Blöcke/Karussell) und "sched:<id>" (Wechselintervall). Timer und laufendes Karussell bleiben lokal. */
let LSYNCED = {};
const LIN_KINDS = { lin: ()=>LIN, mode: ()=>PLAN_GAME_MODE, sched: ()=>CAR_GAME_SCHED };
function lineupState(){
  const o = {};
  Object.entries(LIN_KINDS).forEach(([kind,get])=>Object.keys(get()).forEach(gid=>o[kind+":"+gid]=get()[gid]));
  return o;
}
function pushLineups(){
  if(!SHARED || !S.lineupsShared()) return;
  const cur = lineupState();
  new Set([...Object.keys(cur), ...Object.keys(LSYNCED)]).forEach(k=>{
    const v = cur[k] ?? null, j = JSON.stringify(v);
    if(j !== LSYNCED[k]){ LSYNCED[k] = j; S.push(k, v); }
  });
}
/* Serverstand der Aufstellungen übernehmen; lokale Einträge, die der Server nicht kennt, werden hochgeladen */
function applyRemoteLineups(state){
  let changed = false;
  state.forEach((v,k)=>{
    if(S.isPending(k)) return;
    const i = k.indexOf(":"), kind = k.slice(0,i), gid = k.slice(i+1);
    if(!LIN_KINDS[kind]) return;
    const j = JSON.stringify(v ?? null), obj = LIN_KINDS[kind]();
    LSYNCED[k] = j;
    if(JSON.stringify(obj[gid] ?? null) !== j){
      changed = true;
      if(v == null) delete obj[gid]; else obj[gid] = v;
      // Karussell aus der alten Aufstellung verwerfen, solange es noch nicht läuft
      if(kind === "lin" && CAR[gid] && (CAR[gid].lastTickMs||0) === 0){ delete CAR[gid]; saveCar(); }
    }
  });
  store(P+"_lin2",LIN); store(P+"_plan_game_mode",PLAN_GAME_MODE); store(P+"_car_game_sched",CAR_GAME_SCHED);
  pushLineups();
  return changed;
}
function getGamePlanMode(gid){
  return (gid && PLAN_GAME_MODE[gid]) || SUB_MODE;
}

let returnToCounterGid = null;
function openLineup(gid, opts={}){
  lg = ALL.find(g=>g.id===gid);
  draftPlan = getGamePlan(gid);
  activeBlock = 0;
  selPlayer = null;
  const hasPlan = draftPlan.blocks.some(b=>Object.keys(b).length>0);
  isEditingLineup = opts.forceEdit ? true : !hasPlan;
  returnToCounterGid = opts.returnToCounter ? gid : null;
  drawLineup();
  lineupDlg.showModal();
}

function assignPlayerToSlot(player, targetSlotId, fromSlotId=null){
  const blk = draftPlan.blocks[activeBlock];
  const displaced = blk[targetSlotId];
  for(const k in blk){
    if(blk[k] === player) delete blk[k];
  }
  blk[targetSlotId] = player;
  if(fromSlotId && displaced && displaced !== player){
    blk[fromSlotId] = displaced;
  }
  selPlayer = null;
  drawLineup();
}

function autoDistributeBlocks(){
  const sp = getSplitObj(draftPlan.split);
  const numBlocks = sp.mins.length;
  const tMins = tourneyMinutesMap(lg.id);
  const gkStats = tourneyGkStatsMap(lg.id);

  const localGk = {};
  SQUAD.forEach(p => localGk[p] = Object.assign({}, gkStats[p]));
  const emptyForbidden = new Set();

  const runningMins = {};
  SQUAD.forEach(p => runningMins[p] = tMins[p] || 0);

  let prevGk = null;
  for(let b = 0; b < numBlocks; b++){
    const dur = sp.mins[b] || 0;
    const existing = b === 0 ? Object.values(draftPlan.blocks[0]).filter(p => SQUAD.includes(p)) : [];
    const need = Math.min(SLOTS.length, SQUAD.length) - existing.length;
    const candidates = SQUAD
      .filter(p => !existing.includes(p))
      .sort((a,c) => (runningMins[a] - runningMins[c]) || (Math.random() - 0.5));
    const seven = [...existing, ...candidates.slice(0, Math.max(0, need))];

    const blk = buildBlockLineup(seven, localGk, emptyForbidden, prevGk);
    draftPlan.blocks[b] = blk;
    if(blk.gk){
      localGk[blk.gk].count++;
      localGk[blk.gk].gkMins += dur;
      prevGk = blk.gk;
    }
    seven.forEach(p => { runningMins[p] += dur; });
  }

  selPlayer = null;
  drawLineup();
}

function drawLineup(){
  const sw = isTigSecond(lg);
  const opp = sw ? labelOf(lg,"a") : labelOf(lg,"b");
  const isHome = !sw;
  const dirLabel = isHome ? tr("dirTribune") : tr("dirWall");

  const sp = getSplitObj(draftPlan.split);
  const blk = draftPlan.blocks[activeBlock] || {};
  const onFieldSet = new Set(Object.values(blk));
  const tourneyMins = tourneyMinutesMap(lg.id);

  const tg = tigGames();
  const idx = tg.findIndex(x=>x.id===lg.id);
  const prevG = idx > 0 ? tg[idx-1] : null;
  const nextG = idx < tg.length - 1 ? tg[idx+1] : null;
  const hasPrev = prevG && LIN[prevG.id] && LIN[prevG.id].blocks && LIN[prevG.id].blocks.some(b=>Object.keys(b||{}).length>0);

  const dotsHtml = tg.map((g,i)=>`<span class="${i===idx?"on":""}"></span>`).join("");

  const curGameMode = getGamePlanMode(lg.id);
  const isRollingMode = curGameMode === "carousel";
  if(isRollingMode) activeBlock = 0;
  const curCarSched = getCarSched(lg.id);
  const modeLocked = isGameModeLocked(lg.id);

  const carSchedHtml = isEditingLineup ? `
    <div class="car-sched-box">
      <div class="car-sched-top">
        <span>${esc(tr("carSchedLbl"))}</span>
        <b>${curCarSched.mins > 0 ? `${esc(tr("carSchedActive"))}: ${esc(carSchedLabel(curCarSched))}` : esc(tr("carSchedNone"))}</b>
      </div>
      <div class="car-sched-pills">
        ${CAR_SCHEDULES.map(cs => `<button type="button" class="csched-btn" data-csched="${cs.id}" aria-pressed="${getGameCarSchedId(lg.id)===cs.id}">${esc(carSchedLabel(cs))}</button>`).join("")}
      </div>
    </div>
  ` : "";

  const blockBarHtml = `
    <div class="block-bar" style="grid-template-columns:1fr">
      <div class="btab" aria-pressed="true" style="cursor:default">
        <b>${esc(tr("startLineupTitle"))}</b>
        <span>${esc(tr("modeRolling"))} · ${Object.keys(blk).length}/${SLOTS.length}</span>
      </div>
    </div>`;

  const rowsHtml = [0,1,2].map(r=>{
    const slots = SLOTS.filter(s=>s.row===r);
    return `<div class="prow">${slots.map(s=>{
      const p = blk[s.id];
      const canDropHere = isEditingLineup && selPlayer && !p;
      return `<div class="slot ${p?"filled":""} ${s.gk?"gk":""} ${canDropHere?"target":""}"
                   data-slot="${s.id}" ${p && isEditingLineup ? 'draggable="true"' : ""}>
                <span class="pos-lbl">${slotLabel(s)}</span>
                <span class="p-name">${p ? esc(p) : (isEditingLineup ? "+" : "–")}</span>
                ${p ? `<span class="p-sub">${tr("soFar")}: ${tourneyMins[p]||0}'</span>` : ''}
              </div>`;
    }).join("")}</div>`;
  }).join("");

  const tourneyGkMins = tourneyGkMinutesMap(lg.id);
  const sortedSquad = [...SQUAD].sort((a,b) => ((tourneyMins[a]||0) - (tourneyMins[b]||0)) || a.localeCompare(b));
  const minPlayed = Math.min(...sortedSquad.map(p => tourneyMins[p]||0));

  const benchHtml = sortedSquad.map(p=>{
    const onField = onFieldSet.has(p);
    const isSel = selPlayer === p;
    const prevMins = tourneyMins[p] || 0;
    const prevGk = tourneyGkMins[p] || 0;
    const badgeCls = prevMins === minPlayed ? "high" : "";
    return `<button type="button" class="pchip ${onField?"onfield":""} ${isSel?"selected":""}"
                    draggable="true" data-bench="${esc(p)}">
              <span>${esc(p)}</span>
              <span class="pchip-badges">
                ${prevGk>0?`<span class="min-badge" style="background:rgba(245,209,40,0.35);color:var(--ink)" title="Bisherige Torwart-Minuten">🧤${prevGk}'</span>`:""}
                <span class="min-badge ${badgeCls}" title="Bisher gespielte Turnierminuten">${prevMins}'</span>
              </span>
            </button>`;
  }).join("");

  const editControlsHtml = isEditingLineup ? `
    <div class="pitch-wrap">
      <div class="pitch-dir">${isRollingMode ? `${dirLabel} · ${tr("startLineupTitle")}` : `${dirLabel} · Block ${activeBlock+1} (${sp.ranges[activeBlock]})`}</div>
      <div class="pitch-rows">${rowsHtml}</div>
    </div>

    <div class="bench-head">
      <span>${tr("squadHead")}</span>
      <div class="bench-tools">
        <button type="button" class="copy-prev" id="autoRotBtn" title="Verteilt alle Spieler fair auf die Blöcke">${tr("fairDist")}</button>
        ${hasPrev ? `<button type="button" class="copy-prev" id="copyPrevBtn">${tr("likePrev")} ${prevG.t}</button>` : ""}
      </div>
    </div>
    <div class="bench">${benchHtml}</div>

    <div class="lineup-actions">
      <button type="button" class="btn-save" id="saveLineupBtn">${tr("savePlan")}</button>
      <button type="button" class="btn-clear" id="clearLineupBtn">${tr("clearBlock")}</button>
    </div>
  ` : `
    <div class="view-banner">
      <span>${tr("swipeHint")}</span>
      <button type="button" class="edit-toggle-btn" id="startEditBtn">${tr("editBtn")}</button>
    </div>

    <div class="pitch-wrap readonly">
      <div class="pitch-dir">${isRollingMode ? `${dirLabel} · ${tr("startLineupTitle")}` : `${dirLabel} · Block ${activeBlock+1} (${sp.ranges[activeBlock]})`}</div>
      <div class="pitch-rows">${rowsHtml}</div>
    </div>
  `;

  document.getElementById("lineupBody").innerHTML = `
    <div class="game-nav">
      <button type="button" class="gnav-btn" id="prevGameBtn" ${!prevG?"disabled":""} aria-label="Vorheriges Spiel">‹</button>
      <div class="gnav-title">
        <h2>${lg.t}${tr("clockSuffix")} · ${gameLabel(lg)}</h2>
        <p>vs. ${esc(opp)} · ${tr("field")} ${lg.f}</p>
        <div class="gnav-dots">${dotsHtml}</div>
      </div>
      <button type="button" class="gnav-btn" id="nextGameBtn" ${!nextG?"disabled":""} aria-label="Nächstes Spiel">›</button>
    </div>

    ${isEditingLineup && !modeLocked ? `
    <div class="mode-switch" style="margin-bottom:8px">
      <button type="button" id="planModeBlocksBtn" aria-pressed="${!isRollingMode}">${tr("modeBlocks")}</button>
      <button type="button" id="planModeCarBtn" aria-pressed="${isRollingMode}">${tr("modeCar")}</button>
    </div>` : ""}

    ${isRollingMode ? blockBarHtml : `
    <div class="block-bar">
      <div class="block-tabs">${sp.mins.map((m, i)=>{
        const count = Object.keys(draftPlan.blocks[i]||{}).length;
        return `<button type="button" class="btab" data-bidx="${i}" aria-pressed="${activeBlock===i}">
          <b>${tr("block")} ${i+1} (${m} ${tr("minUnit")})</b>
          <span>${sp.ranges[i]} · ${count}/${SLOTS.length}</span>
        </button>`;
      }).join("")}</div>
      ${isEditingLineup ? `<button type="button" class="split-btn" id="cycleSplitBtn" title="Zeitaufteilung wechseln">⏱ ${splitLabel(sp)}</button>` : `<span class="split-btn" style="opacity:.8">⏱ ${splitLabel(sp)}</span>`}
    </div>`}
    ${isRollingMode ? carSchedHtml : ""}

    ${editControlsHtml}
  `;

  const body = document.getElementById("lineupBody");

  const pmb = document.getElementById("planModeBlocksBtn");
  const pmc = document.getElementById("planModeCarBtn");
  if(pmb) pmb.onclick = ()=>{
    if(modeLocked) return;
    PLAN_GAME_MODE[lg.id] = "blocks";
    savePlanGameMode();
    isEditingLineup = true;
    drawLineup();
  };
  if(pmc) pmc.onclick = ()=>{
    if(modeLocked) return;
    PLAN_GAME_MODE[lg.id] = "carousel";
    savePlanGameMode();
    activeBlock = 0;
    isEditingLineup = true;
    drawLineup();
  };

  document.getElementById("prevGameBtn").onclick = ()=>switchLineupGame(-1);
  document.getElementById("nextGameBtn").onclick = ()=>switchLineupGame(1);

  body.querySelectorAll("[data-bidx]").forEach(btn=>{
    btn.onclick = ()=>{ activeBlock = Number(btn.dataset.bidx); selPlayer = null; drawLineup(); };
  });
  body.querySelectorAll("[data-csched]").forEach(btn=>{
    btn.onclick = ()=>{
      const chosen = btn.dataset.csched;
      if(chosen === CAR_SCHED_ID) delete CAR_GAME_SCHED[lg.id];
      else CAR_GAME_SCHED[lg.id] = chosen;
      saveCarGameSched();
      drawLineup();
    };
  });

  if(!isEditingLineup){
    document.getElementById("startEditBtn").onclick = ()=>{
      isEditingLineup = true;
      drawLineup();
    };
    return;
  }

  const cycleSplitBtn = document.getElementById("cycleSplitBtn");
  if(cycleSplitBtn) cycleSplitBtn.onclick = ()=>{
    const curIdx = SPLITS.findIndex(s=>s.id===draftPlan.split);
    const nextSp = SPLITS[(curIdx + 1) % SPLITS.length];
    draftPlan.split = nextSp.id;
    draftPlan.blocks = Array.from({length:nextSp.mins.length}, (_,i)=> Object.assign({}, draftPlan.blocks[i] || {}));
    if(activeBlock >= draftPlan.blocks.length) activeBlock = draftPlan.blocks.length - 1;
    drawLineup();
  };

  document.getElementById("autoRotBtn").onclick = autoDistributeBlocks;

  const cp = document.getElementById("copyPrevBtn");
  if(cp) cp.onclick = ()=>{
    draftPlan = getGamePlan(prevG.id);
    activeBlock = 0;
    selPlayer = null;
    drawLineup();
  };

  document.getElementById("clearLineupBtn").onclick = ()=>{
    draftPlan.blocks[activeBlock] = {};
    selPlayer = null;
    drawLineup();
  };

  document.getElementById("saveLineupBtn").onclick = ()=>{
    persistDraftPlan();
    if(CAR[lg.id] && (CAR[lg.id].lastTickMs || 0) === 0){
      delete CAR[lg.id];
      saveCar();
      ensureCarousel(lg.id);
    }
    const backGid = returnToCounterGid;
    returnToCounterGid = null;
    isEditingLineup = false;
    drawLineup();
    renderList();
    if(backGid){
      lineupDlg.close();
      openCounter(backGid);
    }
  };

  body.querySelectorAll("[data-bench]").forEach(el=>{
    const player = el.dataset.bench;
    el.onclick = ()=>{
      if(selPlayer === player){ selPlayer = null; }
      else {
        const freeSlots = SLOTS.filter(s=>!blk[s.id]);
        if(freeSlots.length === 1 && !onFieldSet.has(player)){
          assignPlayerToSlot(player, freeSlots[0].id);
          return;
        }
        selPlayer = player;
      }
      drawLineup();
    };
    el.addEventListener("dragstart", e=>{
      dragPayload = {type:"bench", player, fromSlot:null};
      e.dataTransfer.effectAllowed = "move";
    });
  });

  body.querySelectorAll("[data-slot]").forEach(el=>{
    const sid = el.dataset.slot;
    const currentP = blk[sid];

    el.onclick = ()=>{
      if(selPlayer){
        assignPlayerToSlot(selPlayer, sid);
      } else if(currentP){
        delete blk[sid];
        drawLineup();
      }
    };

    if(currentP){
      el.addEventListener("dragstart", e=>{
        dragPayload = {type:"slot", player:currentP, fromSlot:sid};
        e.dataTransfer.effectAllowed = "move";
      });
    }

    el.addEventListener("dragover", e=>{ e.preventDefault(); el.classList.add("over"); });
    el.addEventListener("dragleave", ()=>el.classList.remove("over"));
    el.addEventListener("drop", e=>{
      e.preventDefault();
      el.classList.remove("over");
      if(dragPayload){
        assignPlayerToSlot(dragPayload.player, sid, dragPayload.fromSlot);
        dragPayload = null;
      }
    });
  });
}

/* Interactive Card-Like Touch Swipe Gesture on Lineup Modal */
let touchStartX = 0, touchStartY = 0, isSwipingCard = false, swipeLockedVertical = false;

function getSwipePeeks(){
  let pl = document.getElementById("swipePeekL");
  let pr = document.getElementById("swipePeekR");
  if(!pl){
    pl = document.createElement("div"); pl.id = "swipePeekL"; pl.className = "swipe-peek left";
    pr = document.createElement("div"); pr.id = "swipePeekR"; pr.className = "swipe-peek right";
    lineupDlg.appendChild(pl); lineupDlg.appendChild(pr);
  }
  return [pl, pr];
}

lineupDlg.addEventListener("touchstart", e=>{
  if(isAnimatingLineup || e.touches.length !== 1) return;
  // Don't hijack drag-and-drop on filled pitch slots
  if(e.target.closest(".slot[draggable='true']")) return;
  touchStartX = e.touches[0].clientX;
  touchStartY = e.touches[0].clientY;
  isSwipingCard = false;
  swipeLockedVertical = false;
}, {passive:true});

lineupDlg.addEventListener("touchmove", e=>{
  if(!touchStartX || swipeLockedVertical || isAnimatingLineup || e.touches.length !== 1) return;
  const dx = e.touches[0].clientX - touchStartX;
  const dy = e.touches[0].clientY - touchStartY;

  if(!isSwipingCard){
    if(Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)){
      swipeLockedVertical = true;
      return;
    }
    if(Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.2){
      isSwipingCard = true;
    } else {
      return;
    }
  }

  const tg = tigGames();
  const idx = tg.findIndex(x=>x.id===lg.id);
  const canPrev = idx > 0;
  const canNext = idx < tg.length - 1;
  const atEdge = (dx > 0 && !canPrev) || (dx < 0 && !canNext);

  // Rubber-band resistance at edges, 1:1 follow otherwise
  const effDx = atEdge ? dx * 0.25 : dx * 0.92;
  const rot = Math.max(-3.5, Math.min(3.5, effDx * 0.012));
  const body = document.getElementById("lineupBody");
  if(body){
    body.style.transition = "none";
    body.style.transform = `translate3d(${effDx}px, 0, 0) rotate(${rot}deg)`;
    body.style.opacity = atEdge ? "1" : String(Math.max(0.65, 1 - Math.abs(effDx)/650));
  }

  const [pl, pr] = getSwipePeeks();
  if(dx > 28 && canPrev){
    pl.textContent = `‹ ${tg[idx-1].t}${tr("clockSuffix")}`;
    pl.style.opacity = String(Math.min(1, (dx - 28)/60));
    pr.style.opacity = "0";
  } else if(dx < -28 && canNext){
    pr.textContent = `${tg[idx+1].t}${tr("clockSuffix")} ›`;
    pr.style.opacity = String(Math.min(1, (-dx - 28)/60));
    pl.style.opacity = "0";
  } else {
    pl.style.opacity = "0";
    pr.style.opacity = "0";
  }
}, {passive:true});

lineupDlg.addEventListener("touchend", e=>{
  const [pl, pr] = getSwipePeeks();
  pl.style.opacity = "0";
  pr.style.opacity = "0";

  if(!touchStartX || !isSwipingCard || e.changedTouches.length !== 1){
    touchStartX = 0; touchStartY = 0; isSwipingCard = false; swipeLockedVertical = false;
    return;
  }
  const dx = e.changedTouches[0].clientX - touchStartX;
  touchStartX = 0; touchStartY = 0; isSwipingCard = false; swipeLockedVertical = false;

  const body = document.getElementById("lineupBody");
  if(Math.abs(dx) > 68){
    switchLineupGame(dx < 0 ? 1 : -1, true);
  } else if(body){
    // Snap smoothly back to center like a physical card
    body.style.transition = "transform .28s cubic-bezier(.22,1.25,.36,1), opacity .2s";
    body.style.transform = "translate3d(0,0,0) rotate(0deg)";
    body.style.opacity = "1";
    setTimeout(()=>{ if(body){ body.style.transition=""; body.style.transform=""; body.style.opacity=""; } }, 290);
  }
}, {passive:true});

lineupDlg.addEventListener("close", ()=>{ renderList(); });

document.getElementById("lineupClose").onclick = ()=>{
  const backGid = returnToCounterGid;
  returnToCounterGid = null;
  lineupDlg.close();
  if(backGid) openCounter(backGid);
};
lineupDlg.addEventListener("click", e=>{if(e.target===lineupDlg) lineupDlg.close()});

/* =========================================================
   TORZÄHLER & TIMER MIT DYNAMISCHEN WECHSEL-ALARMEN
   ========================================================= */
function ask(text,ok){
  const d=document.getElementById("ask");
  document.getElementById("askText").textContent=text;
  document.getElementById("askOk").textContent=ok;
  d.showModal();
  return new Promise(res=>{
    const done=v=>{d.close();res(v)};
    document.getElementById("askOk").onclick=()=>done(true);
    document.getElementById("askNo").onclick=()=>done(false);
    d.oncancel=e=>{e.preventDefault();done(false)};
  });
}

const cnt = document.getElementById("cnt");
let cg=null, cur=null, editing=false, cntTimer=null;

function openCounter(id){
  cg = ALL.find(g=>g.id===id);
  const r = RES[id];
  editing = !!(r && r.saved);
  // If game is already saved/finished, ensure timer is stopped and marked buzzed so opening to edit never vibrates
  if(editing && TIM[id]){
    if(TIM[id].start){
      TIM[id].acc = Math.min(GAMEMS, TIM[id].acc + (Date.now()-TIM[id].start));
      TIM[id].start = null;
      releaseWake();
    }
    TIM[id].buzzed = true;
    saveTim();
  }
  cur = r ? {a:r.a, b:r.b, pen:r.pen||null} : {a:0, b:0, pen:null};
  tmrMode = (CAR[id] && (CAR[id].lastTickMs||0) > 0) ? "carousel" : getGamePlanMode(id);
  drawCounter();
  cnt.showModal();
  clearInterval(cntTimer);
  cntTimer = setInterval(drawTime, 250);
}

function getCurrentBlockIndex(ms, sp){
  const sec = Math.floor(ms/1000);
  let acc = 0;
  for(let i=0; i<sp.mins.length; i++){
    acc += sp.mins[i]*60;
    if(sec < acc) return i;
  }
  return sp.mins.length - 1;
}

function ensureCarousel(gid){
  if(CAR[gid] && CAR[gid].active && CAR[gid].bench) return CAR[gid];
  // Seed from Block 1 of game plan if available, otherwise first 5 of SQUAD
  const plan = getGamePlan(gid);
  const b0 = (plan.blocks && plan.blocks[0]) || {};
  const used = new Set();
  const pick = (cand) => {
    if(cand && SQUAD.includes(cand) && !used.has(cand)){ used.add(cand); return cand; }
    const next = SQUAD.find(p => !used.has(p));
    used.add(next);
    return next;
  };
  const active = { gk: pick(b0.gk) };
  FIELD_ORDER.forEach((pos, i) => { active[CAR_KEYS[i]] = pick(b0[pos]); });
  // Order bench so kids with fewest tournament minutes are first in queue!
  const tMins = tourneyMinutesMap(gid);
  const bench = SQUAD.filter(p => !used.has(p)).sort((a,b) => (tMins[a] - tMins[b]));
  const fieldMs = {}, gkMs = {}, stintStartMs = {};
  SQUAD.forEach(p => { fieldMs[p] = 0; gkMs[p] = 0; stintStartMs[p] = 0; });
  CAR[gid] = { active, bench, fieldMs, gkMs, stintStartMs, lastTickMs: 0 };
  saveCar();
  return CAR[gid];
}

function syncCarouselClock(gid, nowElapsed){
  const c = ensureCarousel(gid);
  const capped = Math.min(nowElapsed, GAMEMS);
  const dt = Math.max(0, capped - (c.lastTickMs || 0));
  if(dt > 0){
    const act = c.active;
    if(act.gk) c.gkMs[act.gk] = (c.gkMs[act.gk] || 0) + dt;
    CAR_KEYS.forEach(k => {
      if(act[k]) c.fieldMs[act[k]] = (c.fieldMs[act[k]] || 0) + dt;
    });
    c.lastTickMs = capped;
  }
  return c;
}

function getLongestFieldSlot(c, nowElapsed){
  let bestSlot = CAR_KEYS[0];
  let bestDur = -1;
  CAR_KEYS.forEach(slot => {
    const p = c.active[slot];
    const dur = nowElapsed - (c.stintStartMs[p] || 0);
    if(dur > bestDur){ bestDur = dur; bestSlot = slot; }
  });
  return bestSlot;
}

function performCarouselSub(gid, benchPlayer){
  const nowE = Math.min(elapsed(gid), GAMEMS);
  const c = syncCarouselClock(gid, nowE);
  const targetSlot = carSelFieldSlot || getLongestFieldSlot(c, nowE);
  const outPlayer = c.active[targetSlot];
  if(!outPlayer || outPlayer === benchPlayer) return;

  // Replace player on field
  c.active[targetSlot] = benchPlayer;
  c.stintStartMs[benchPlayer] = nowE;

  // Update bench queue: remove incoming player, append outgoing player to the back of the queue!
  c.bench = c.bench.filter(p => p !== benchPlayer);
  c.bench.push(outPlayer);
  c.stintStartMs[outPlayer] = nowE;

  carSelFieldSlot = null;
  saveCar();
}

function fmtShortMinSec(ms){
  const s = Math.max(0, Math.floor(ms/1000));
  return `${Math.floor(s/60)}:${String(s%60).padStart(2,"0")}`;
}

function renderCarouselView(gid, nowE){
  const c = syncCarouselClock(gid, nowE);
  const tMins = tourneyMinutesMap(gid);
  const dueSlot = carSelFieldSlot || getLongestFieldSlot(c, nowE);
  const duePlayer = c.active[dueSlot];
  const gkP = c.active.gk;
  const gkMin = Math.round(((c.gkMs[gkP]||0) + (c.fieldMs[gkP]||0)) / 60000) + (tMins[gkP] || 0);

  const fieldCardsHtml = CAR_KEYS.filter(slot => c.active[slot]).map(slot => {
    const p = c.active[slot];
    const totMin = Math.round(((c.fieldMs[p]||0) + (c.gkMs[p]||0)) / 60000) + (tMins[p] || 0);
    const isDue = slot === dueSlot;
    const isSel = carSelFieldSlot === slot;
    return `
      <button type="button" class="car-fcard ${isDue?"due":""} ${isSel?"sel":""}" data-car-slot="${slot}">
        <div>
          <b>${esc(p)}</b>
          <span>${isSel ? tr("selectedOut") : isDue ? tr("nextOut") : (LANG==="en" ? "On pitch" : "Auf Feld")}</span>
        </div>
        <span class="stint-tag">${totMin} ${tr("minUnit")}</span>
      </button>
    `;
  }).join("");

  const benchCardsHtml = c.bench.map((p, idx) => {
    const totMin = Math.round(((c.fieldMs[p]||0) + (c.gkMs[p]||0)) / 60000) + (tMins[p] || 0);
    const isNext = idx === 0;
    return `
      <button type="button" class="car-bchip ${isNext?"next-in":""}" data-car-in="${esc(p)}">
        <b>${isNext ? "▶ " : ""}${esc(p)}</b>
        <span>${totMin} ${tr("minUnit")}</span>
      </button>
    `;
  }).join("");

  return `
    <div class="car-wrap">
      <div class="car-sec-lbl">
        <span>${tr("onField5")}</span>
        <span>${tr("subOut")}: <b>${esc(duePlayer)}</b></span>
      </div>
      <button type="button" class="car-gk-row ${carSelFieldSlot==="gk"?"sel":""}" data-car-slot="gk">
        <span>🧤 ${tr("gkLbl")}: <b>${esc(gkP)}</b></span>
        <small>${gkMin} ${tr("minUnit")}</small>
      </button>
      <div class="car-field-grid">${fieldCardsHtml}</div>
      <div class="car-sec-lbl" style="margin-top:2px">
        <span>${tr("benchQueue")}</span>
        <span>${tr("tapSubIn")}</span>
      </div>
      <div class="car-bench-grid">${benchCardsHtml}</div>
    </div>
  `;
}

function renderAllBlocksColumns(plan, sp, curBlkIdx, isPreWarning, over){
  const colsClass = sp.mins.length === 2 ? "blk-cols cols-2" : (sp.mins.length === 4 ? "blk-cols cols-4" : "blk-cols");
  const colsStyle = `grid-template-columns:repeat(${sp.mins.length <= 3 ? sp.mins.length : 2},1fr)`;
  const colsHtml = sp.mins.map((m, idx) => {
    const blk = plan.blocks[idx] || {};
    const isActive = !over && idx === curBlkIdx;
    const isNextUp = !over && isPreWarning && idx === curBlkIdx + 1;
    const isPast = over || idx < curBlkIdx;
    const cls = isActive ? "active" : (isNextUp ? "next-up" : (isPast ? "past" : ""));
    const badge = isActive ? tr("nowBadge") : (isNextUp ? tr("readyBadge") : sp.ranges[idx]);

    const gk = blk.gk ? esc(blk.gk) : "–";
    const out = FIELD_ORDER.map(k => blk[k] || "–");

    return `
      <div class="blk-col ${cls}">
        <div class="blk-col-head">
          <b>${tr("block")} ${idx+1} (${m}')</b>
          <span>${badge}</span>
        </div>
        <div class="blk-gk" title="Torwart">🧤 ${gk}</div>
        <div class="blk-list">
          ${out.map(n => `<div class="blk-p">${esc(n)}</div>`).join("")}
        </div>
      </div>
    `;
  }).join("");
  return `<div class="${colsClass}" style="${colsStyle}">${colsHtml}</div>`;
}

function buzz(pattern){
  if(!VIB_ENABLED) return;
  try{ if(navigator.vibrate) navigator.vibrate(pattern); }catch(err){}
}

function drawTime(){
  const v = document.getElementById("tmrVal");
  if(!v || !cg) return;
  let e = elapsed(cg.id);
  const t = TIM[cg.id], over = e>=GAMEMS;
  let run = !!(t && t.start);

  // Timer stoppt automatisch bei Spielende (GAMEMS)
  const isGameSaved = !!(RES[cg.id] && RES[cg.id].saved);
  if(over){
    e = GAMEMS;
    if(run){
      t.acc = GAMEMS;
      t.start = null;
      run = false;
      if(!t.buzzed && !editing && !isGameSaved){
        t.buzzed = true;
        buzz([700, 200, 700, 200, 700]);
      } else {
        t.buzzed = true;
      }
      saveTim();
      releaseWake();
      renderList();
    }
  }

  const plan = getGamePlan(cg.id);
  const sp = getSplitObj(plan.split);
  const curBlkIdx = getCurrentBlockIndex(e, sp);
  const carSched = getCarSched(cg.id);
  const activeMarks = (tmrMode === "carousel") ? carSched.marks : sp.marks;

  v.textContent = over ? mmss(GAMEMS) : mmss(e);

  const sec = Math.floor(e/1000);
  const preMark = activeMarks.find(m => PRE_WARN_SEC > 0 && sec >= Math.round(m*60) - PRE_WARN_SEC && sec < Math.round(m*60));
  const nearMark = activeMarks.find(m => sec >= Math.round(m*60) && sec < Math.round(m*60) + 12);

  document.getElementById("tmrBox").classList.toggle("over", over);
  document.getElementById("tmrBox").classList.toggle("swap-alert", !over && (!!nearMark || !!preMark));

  if(over){
    document.getElementById("tmrSub").textContent = tr("timeUp");
  } else if(nearMark){
    document.getElementById("tmrSub").textContent = `${tr("subNow")} (${nearMark}:00)!`;
  } else if(preMark){
    const rem = preMark*60 - sec;
    document.getElementById("tmrSub").textContent = `${tr("subSoon")} ${rem}${tr("subSoonEnd")}`;
  } else {
    document.getElementById("tmrSub").textContent = (tmrMode === "carousel")
      ? `${tr("modeRolling")} · ${carSchedLabel(carSched)}`
      : `${tr("block")} ${curBlkIdx+1} ${tr("blockOf")} ${sp.mins.length} (${sp.ranges[curBlkIdx]})`;
  }

  document.getElementById("tmrBarFill").style.width = Math.min(e/GAMEMS,1)*100 + "%";
  const go = document.getElementById("tmrGo");
  go.textContent = run ? tr("pause") : e ? tr("resume") : tr("start");
  go.classList.toggle("run", run);

  const rosterEl = document.getElementById("tmrRoster");
  if(rosterEl){
    if(tmrMode === "carousel"){
      rosterEl.innerHTML = renderCarouselView(cg.id, e);
      rosterEl.querySelectorAll("[data-car-slot]").forEach(btn => {
        btn.onclick = () => {
          const sl = btn.dataset.carSlot;
          carSelFieldSlot = (carSelFieldSlot === sl) ? null : sl;
          drawTime();
        };
      });
      rosterEl.querySelectorAll("[data-car-in]").forEach(btn => {
        btn.onclick = () => {
          performCarouselSub(cg.id, btn.dataset.carIn);
          drawTime();
        };
      });
    } else {
      rosterEl.innerHTML = renderAllBlocksColumns(plan, sp, curBlkIdx, !!preMark, over);
    }
  }

  if(run && !over && !editing && !isGameSaved){
    t.preBuzzed = t.preBuzzed || {};
    t.marksBuzzed = t.marksBuzzed || {};
    activeMarks.forEach(m=>{
      const markMs = m*60000;
      if(PRE_WARN_SEC > 0 && e >= markMs - PRE_WARN_SEC*1000 && e < markMs && !t.preBuzzed[m]){
        t.preBuzzed[m] = true;
        saveTim();
        buzz([450, 150, 450]);
      }
      if(e >= markMs && !t.marksBuzzed[m]){
        t.marksBuzzed[m] = true;
        saveTim();
        buzz([500, 150, 500, 150, 500]);
      }
    });
  }
}

function shortenTeam(name){
  return name.replace(/^FC\s+/i, "").replace(/\s+Fb\s+Team\s+/i, " ").replace(/\s+(Fa|Fb|F2|ZH)$/i, "");
}

function drawCounter(){
  const r = RES[cg.id];
  const tig = isTig(cg);
  const sw = tig && isTigSecond(cg);
  const leftSide = sw ? "b" : "a";
  const rightSide = sw ? "a" : "b";
  const needPen = !cg.grp && cur.a === cur.b;

  const sideLabel = s => {
    const n = labelOf(cg,s);
    if(nameOf(cg,s)===TIG || (tig && s===(sw?"b":"a"))) return `<b>${esc(TEAM_SHORT)}</b>`;
    return esc(shortenTeam(n));
  };

  const state = editing
    ? tr("stateSaved")
    : r ? tr("stateDraft") : tr("stateNew");

  let tmr = "";
  if(tig && !viewOnly()){
    const plan = getGamePlan(cg.id);
    const sp = getSplitObj(plan.split);
    const cs = getCarSched(cg.id);
    const isCarNow = tmrMode === "carousel";
    const activePillLbl = isCarNow ? carSchedLabel(cs) : splitLabel(sp);
    const isOverridden = isCarNow ? isGameCarSchedOverridden(cg.id) : (sp.id !== DEFAULT_SPLIT_ID);
    const scopeTag = isOverridden ? (LANG==="en"?"Match":"Spiel") : (LANG==="en"?"Default":"Standard");
    const activeMarksNow = isCarNow ? cs.marks : sp.marks;
    const ticksHtml = activeMarksNow.map(m=>`<span class="tmr-tick" style="left:${(m/GAME_MIN)*100}%" data-lbl="${m}:00"></span>`).join("");
    tmr = `
    <div class="tmr" id="tmrBox">
      <div class="tmr-top">
        <span class="tmrval" id="tmrVal">00:00</span>
        <div class="tmr-right">
          <span class="tmrsub" id="tmrSub">${tr("of10")}</span>
          <button type="button" class="split-pill-tmr" id="tmrOpenPlanBtn" title="Bearbeitungsmodus für dieses Spiel öffnen">${esc(tr("editBtn"))}</button>
        </div>
      </div>
      <div class="tmrbar"><span class="tmrbar-fill" id="tmrBarFill"></span>${ticksHtml}</div>
      <div class="tmrbtns">
        <button class="tmrgo" id="tmrGo">${tr("start")}</button>
        <button class="tmrreset" id="tmrReset">${tr("reset")}</button>
      </div>
      <div class="tmr-roster" id="tmrRoster"></div>
    </div>`;
  }

  const ro = !canEditRes();
  const pen = needPen && !ro ? `
    <div class="penpick">
      <p>${tr("penPickQ")}</p>
      <div class="penbtns">${[leftSide,rightSide].map(s=>`<button data-ps="${s}" aria-pressed="${cur.pen===s}">${esc(shortenTeam(labelOf(cg,s)))}</button>`).join("")}</div>
    </div>` : "";

  document.getElementById("cntBody").innerHTML = `
    <h2>${tr("gameNr")} ${cg.nr} · ${cg.t}${tr("clockSuffix")}</h2>
    <p class="modal-sub">${tr("field")} ${cg.f} · ${cg.grp?tr("group")+" "+cg.grp:gameLabel(cg)}</p>
    ${tmr}
    <div class="score-card">
      <div class="cgrid">
        ${[leftSide,rightSide].map((s,i)=>(i?'<div class="csep">:</div>':'')+`
          <div class="cteam">
            <div class="cname" title="${esc(labelOf(cg,s))}">${sideLabel(s)}</div>
            <div class="cnum">${cur[s]}</div>
            ${ro ? "" : `<div class="score-btns">
              <button class="plus" data-s="${s}">${tr("plusGoal")}</button>
              <button class="minus" data-s="${s}" ${cur[s]?"":"disabled"}>−1</button>
            </div>`}
          </div>`).join("")}
      </div>
      ${pen}
      ${ro ? `<p class="cstate">${r ? (r.saved ? (LANG==="en"?"Final result":"Schlussresultat") : (LANG==="en"?"Live score":"Live-Spielstand")) : (LANG==="en"?"No result yet":"Noch kein Resultat")}${r && r.saved && r.a===r.b && r.pen ? (LANG==="en"?" · after penalties":" · nach Penaltyschiessen") : ""}</p>
      <p class="ro-note">${esc(roNote())}</p>
      <button class="btn-clear pin-open" type="button">🔒 ${LANG==="en"?"Enter coach PIN":"Trainer-PIN eingeben"}</button>` : `
      <p class="cstate">${state}</p>
      <button class="btn-save" id="cntSave" ${needPen&&!cur.pen?"disabled":""}>${tr("saveRes")}</button>
      ${r ? `<button class="delbtn" id="cntDel">${tr("delRes")}</button>` : ""}`}
    </div>
  `;

  if(tig && !viewOnly()){
    drawTime();
    document.getElementById("tmrOpenPlanBtn").onclick = ()=>{
      const targetGid = cg.id;
      cnt.close();
      openLineup(targetGid, { forceEdit: true, returnToCounter: true });
    };
    document.getElementById("tmrGo").onclick = ()=>{
      let t = TIM[cg.id] || (TIM[cg.id]={acc:0,start:null,buzzed:false,preBuzzed:{},marksBuzzed:{}});
      if(t.start){
        t.acc = Math.min(GAMEMS, t.acc + (Date.now()-t.start));
        t.start = null;
        releaseWake();
      } else {
        if(t.acc >= GAMEMS){
          t = TIM[cg.id] = {acc:0,start:Date.now(),buzzed:false,preBuzzed:{},marksBuzzed:{}};
        } else {
          t.start = Date.now();
        }
        requestWake();
      }
      saveTim(); drawTime(); renderList();
    };
    document.getElementById("tmrReset").onclick = async()=>{
      if(!elapsed(cg.id) || await ask(tr("askResetTimer"),tr("askResetBtn"))){
        delete TIM[cg.id]; delete CAR[cg.id]; saveTim(); saveCar(); releaseWake(); drawTime(); renderList();
      }
    };
  }

  cnt.querySelectorAll(".plus,.minus").forEach(b=>b.onclick=()=>{
    const s = b.dataset.s;
    cur[s] = Math.max(0, cur[s] + (b.classList.contains("plus")?1:-1));
    if(cur.a !== cur.b) cur.pen = null;
    if(!editing){ RES[cg.id] = {a:cur.a, b:cur.b, saved:false}; saveRes(); }
    drawCounter();
  });

  cnt.querySelectorAll("[data-ps]").forEach(b=>b.onclick=()=>{ cur.pen = b.dataset.ps; drawCounter(); });

  const pinOpen = cnt.querySelector(".pin-open");
  if(pinOpen) pinOpen.onclick = ()=>openPinDialog(()=>{ if(cnt.open && cg) openCounter(cg.id); });

  const cntSaveBtn = document.getElementById("cntSave");
  if(cntSaveBtn) cntSaveBtn.onclick = ()=>{
    RES[cg.id] = {a:cur.a, b:cur.b, saved:true};
    if(!cg.grp && cur.a===cur.b) RES[cg.id].pen = cur.pen;
    if(TIM[cg.id]){
      if(TIM[cg.id].start){
        TIM[cg.id].acc = Math.min(GAMEMS, TIM[cg.id].acc + (Date.now()-TIM[cg.id].start));
        TIM[cg.id].start = null;
        releaseWake();
      }
      TIM[cg.id].buzzed = true;
      saveTim();
    }
    saveRes();
    cnt.close();
  };

  const d = document.getElementById("cntDel");
  if(d) d.onclick = async()=>{
    if(await ask(tr("askDelRes"),tr("askDelBtn"))){
      delete RES[cg.id]; saveRes(); cnt.close();
    }
  };
}

document.getElementById("cntClose").onclick = ()=>cnt.close();
cnt.addEventListener("click", e=>{
  if(e.target===cnt){
    const running = cg && TIM[cg.id] && TIM[cg.id].start;
    if(!running) cnt.close();
  }
});
cnt.addEventListener("close", ()=>{ clearInterval(cntTimer); renderList(); });

function formatCountdown(diffMs){
  const totSec = Math.max(0, Math.ceil(diffMs / 1000));
  const hrs = Math.floor(totSec / 3600);
  const mins = Math.floor((totSec % 3600) / 60);
  const secs = totSec % 60;
  if(hrs > 0){
    return {
      main: `${hrs}h ${String(mins).padStart(2,"0")}m`,
      sub: LANG === "en" ? "hours / min" : "Std / Min"
    };
  }
  return {
    main: `${String(mins).padStart(2,"0")}:${String(secs).padStart(2,"0")}`,
    sub: LANG === "en" ? "min : sec" : "Min : Sek"
  };
}

function renderNextCountdown(){
  const box = document.getElementById("nextCountdown");
  if(!box) return;
  if(tab==="more"){ box.innerHTML=""; return; }
  const tg = tigGames();
  const now = new Date();
  const tourneyDay = TOURNEY_DAY;
  const isSameDay = now.toDateString() === tourneyDay.toDateString();

  // Find currently running or next upcoming team game
  let liveGame = null;
  let nextGame = null;

  for(const g of tg){
    const r = RES[g.id];
    const isSaved = !!(r && r.saved);
    const start = toDate(g.t);
    const end = new Date(start.getTime() + GAMEMS);
    if(isSameDay && !isSaved && now >= start && now < end){
      liveGame = g;
      break;
    }
    if(!isSaved && (!isSameDay || start > now)){
      nextGame = g;
      break;
    }
  }

  if(liveGame){
    const remMs = Math.max(0, toDate(liveGame.t).getTime() + GAMEMS - now.getTime());
    const cd = formatCountdown(remMs);
    box.innerHTML = `
      <button type="button" class="next-cd glass live-now" data-cd-gid="${liveGame.id}">
        <div class="next-cd-left">
          <div class="next-cd-kicker">🔴 ${esc(tr("cdLiveNow"))} · ${tr("field")} ${liveGame.f}</div>
          <div class="next-cd-opp">${esc(gameLabel(liveGame))} · ${matchupHtml(liveGame)}</div>
        </div>
        <div class="next-cd-pill">${cd.main}<small>${LANG==="en"?"left":"Restzeit"}</small></div>
      </button>`;
    box.querySelector("[data-cd-gid]").onclick = ()=>openCounter(liveGame.id);
    return;
  }

  if(nextGame){
    const start = toDate(nextGame.t);
    const diffMs = start.getTime() - now.getTime();
    const isSoon = diffMs > 0 && diffMs <= 5 * 60000;
    const cd = diffMs > 0 ? formatCountdown(diffMs) : { main: nextGame.t, sub: tr("cdStartsAt") };
    const kicker = isSoon ? `⚡ ${tr("cdReadySoon")}` : `⏳ ${tr("cdNextIn")}`;
    box.innerHTML = `
      <button type="button" class="next-cd glass ${isSoon?"soon":""}" data-cd-gid="${nextGame.id}">
        <div class="next-cd-left">
          <div class="next-cd-kicker">${esc(kicker)}</div>
          <div class="next-cd-opp">${nextGame.t}${tr("clockSuffix")} · ${tr("field")} ${nextGame.f} · ${matchupHtml(nextGame)}</div>
        </div>
        <div class="next-cd-pill">${cd.main}<small>${esc(cd.sub)}</small></div>
      </button>`;
    box.querySelector("[data-cd-gid]").onclick = ()=>openCounter(nextGame.id);
    return;
  }

  box.innerHTML = "";
}

setInterval(()=>{
  document.querySelectorAll("[data-tm]").forEach(e=>e.textContent=shortT(elapsed(e.dataset.tm)));
  renderNextCountdown();
},1000);
document.querySelectorAll("[data-tab]").forEach(b=>b.onclick=()=>{ tab=b.dataset.tab; renderList(); });

/* =========================================================
   HALLENPLAN
   ========================================================= */
const NS="http://www.w3.org/2000/svg";
function el(tag,attrs={},parent,text){const e=document.createElementNS(NS,tag);for(const k in attrs)e.setAttribute(k,attrs[k]);if(text!=null)e.textContent=text;if(parent)parent.appendChild(e);return e}
const map=document.getElementById("map");
el("rect",{x:10,y:10,width:980,height:620,rx:20,class:"hallwall"},map);
if(HALL_FIELDS===2){
  /* Zwei Felder quer nebeneinander */
  el("text",{id:"svgHallTxt",x:500,y:50,"text-anchor":"middle",class:"zonetxt"},map,"");
  el("rect",{x:30,y:560,width:940,height:52,rx:12,class:"zone"},map);
  el("text",{id:"svgTribTxt",x:500,y:595,"text-anchor":"middle",class:"zonetxt"},map,"");
  const leit=el("g",{class:"leit"},map);
  el("rect",{x:430,y:490,width:140,height:52,rx:10},leit);
  el("text",{id:"svgJuryTxt",x:500,y:524,"text-anchor":"middle"},leit,"");
  [[1,50],[2,520]].forEach(([n,x])=>{
    const g=el("g",{},map),y=75,w=430,h=400;
    el("rect",{class:"court",x,y,width:w,height:h,rx:12},g);
    el("rect",{class:"courtl",x:x+14,y:y+14,width:w-28,height:h-28,rx:6},g);
    el("line",{x1:x+14,y1:y+h/2,x2:x+w-14,y2:y+h/2,stroke:"#fff","stroke-width":4},g);
    el("circle",{cx:x+w/2,cy:y+h/2,r:46,fill:"none",stroke:"#fff","stroke-width":4},g);
    if(HALL.penaltyBox){
      el("rect",{x:x+w/2-95,y:y+14,width:190,height:66,fill:"none",stroke:"#f5d128","stroke-width":5},g);
      el("rect",{x:x+w/2-95,y:y+h-80,width:190,height:66,fill:"none",stroke:"#f5d128","stroke-width":5},g);
    }
    el("rect",{x:x+w/2-45,y:y+4,width:90,height:12,rx:4,fill:"#1c2b3a"},g);
    el("rect",{x:x+w/2-45,y:y+h-16,width:90,height:12,rx:4,fill:"#1c2b3a"},g);
    const num=el("g",{class:"num"},g);
    el("circle",{cx:x+36,cy:y+38,r:22},num);
    el("text",{x:x+36,y:y+47,"text-anchor":"middle"},num,n);
    el("text",{id:"svgField"+n,class:"fmt",x:x+w/2,y:y+h/2-55,"text-anchor":"middle"},g,`Feld ${n}`);
  });
} else {
  /* Ein Feld, Spielrichtung oben/unten */
  el("rect",{x:30,y:22,width:940,height:48,rx:12,fill:"rgba(245,209,40,0.28)"},map);
  el("text",{id:"svgHallTxt",x:500,y:54,"text-anchor":"middle",class:"zonetxt"},map,"");
  el("rect",{x:30,y:564,width:940,height:48,rx:12,class:"zone"},map);
  el("text",{id:"svgTribTxt",x:500,y:596,"text-anchor":"middle",class:"zonetxt"},map,"");
  const leit=el("g",{class:"leit"},map);
  el("rect",{x:780,y:492,width:180,height:50,rx:10},leit);
  el("text",{id:"svgJuryTxt",x:870,y:524,"text-anchor":"middle"},leit,"");
  const g=el("g",{},map),x=160,y=84,w=680,h=396;
  el("rect",{class:"court",x,y,width:w,height:h,rx:14},g);
  el("rect",{class:"courtl",x:x+16,y:y+16,width:w-32,height:h-32,rx:8},g);
  el("line",{x1:x+16,y1:y+h/2,x2:x+w-16,y2:y+h/2,stroke:"#fff","stroke-width":4},g);
  el("circle",{cx:x+w/2,cy:y+h/2,r:52,fill:"none",stroke:"#fff","stroke-width":4},g);
  if(HALL.penaltyBox){
    // Gelbe Strafraumlinie
    el("rect",{x:x+w/2-135,y:y+16,width:270,height:74,fill:"none",stroke:"#f5d128","stroke-width":5},g);
    el("rect",{x:x+w/2-135,y:y+h-90,width:270,height:74,fill:"none",stroke:"#f5d128","stroke-width":5},g);
  }
  el("rect",{x:x+w/2-55,y:y+4,width:110,height:14,rx:4,fill:"#1c2b3a"},g);
  el("rect",{x:x+w/2-55,y:y+h-18,width:110,height:14,rx:4,fill:"#1c2b3a"},g);
  if(HALL.bibs){
    // Überzieher neben dem Tor
    el("rect",{x:x+w/2+70,y:y+h-38,width:120,height:26,rx:6,fill:"#f5d128"},g);
    el("text",{x:x+w/2+130,y:y+h-20,"text-anchor":"middle",fill:"#2b2300",font:"700 15px 'Plus Jakarta Sans',sans-serif"},g,"🦺 Überzieher");
  }
  el("text",{id:"svgField1",class:"fmt",x:x+w/2,y:y+h/2-62,"text-anchor":"middle"},g,`Feld 1 · ${FORMAT}`);
}
const mapdlg=document.getElementById("mapdlg");

document.getElementById("mapClose").onclick=()=>mapdlg.close();
mapdlg.addEventListener("click",e=>{if(e.target===mapdlg)mapdlg.close()});

/* =========================================================
   BILD-EXPORT & WEB SHARE (WHATSAPP)
   ========================================================= */
const exp=document.getElementById("exp");
function openParentsShare(){
  document.getElementById("expBody").innerHTML=`<h2>${tr("shareTitle")}</h2><p class="modal-sub">${esc(TIG)} · ${esc(T.name)}</p><div id="expOut"></div>`;
  exp.showModal();
  makeImage();
};
document.getElementById("expClose").onclick=()=>exp.close();
exp.addEventListener("click",e=>{if(e.target===exp)exp.close()});

const IC={
  bgTop:"#e6efe9", bgBot:"#dce6ee", ink:"#12221c", inkSoft:"#1d352c",
  muted:"#566861", card:"rgba(255,255,255,0.92)", cardBorder:"rgba(255,255,255,0.95)",
  g1:"#1f804a", g1Soft:"rgba(31,128,74,0.13)",
  g2:"#2f6fd1", g2Soft:"rgba(47,111,209,0.13)",
  marker:"#f5d128", markerInk:"#2b2300",
  win:"#1c7d47", winSoft:"rgba(28,125,71,0.14)",
  draw:"#4a5c55", drawSoft:"rgba(74,92,85,0.12)",
  loss:"#d93b2f", lossSoft:"rgba(217,59,47,0.12)",
  none:"#9aa8a2"
};
const CF='"Barlow Condensed","Arial Narrow",sans-serif',BF='"Plus Jakarta Sans",system-ui,sans-serif';
function rr(x,X,Y,w,h,r){x.beginPath();x.moveTo(X+r,Y);x.arcTo(X+w,Y,X+w,Y+h,r);x.arcTo(X+w,Y+h,X,Y+h,r);x.arcTo(X,Y+h,X,Y,r);x.arcTo(X,Y,X+w,Y,r);x.closePath()}
function fit(x,txt,max,size,weight,fam){let s=size;for(;s>=Math.round(size*.70);s--){x.font=`${weight} ${s}px ${fam}`;if(x.measureText(txt).width<=max)return txt}let t=txt;while(t.length>3&&x.measureText(t+"…").width>max)t=t.slice(0,-1);return t+"…"}

function tigStats(){
  const s={sp:0,w:0,d:0,l:0,gf:0,ga:0};
  tigGames().forEach(g=>{
    const r=RES[g.id]; if(!r||!r.saved) return;
    const sw=isTigSecond(g), f=sw?r.b:r.a, a=sw?r.a:r.b;
    s.sp++; s.gf+=f; s.ga+=a;
    if(!g.grp && r.pen){
      const tigWon = (sw && r.pen==="b") || (!sw && r.pen==="a");
      tigWon ? s.w++ : s.l++;
    } else {
      f>a ? s.w++ : f<a ? s.l++ : s.d++;
    }
  });
  return s;
}

function drawImage(){
  const tg=tigGames(), tf=tigFinal(), s=tigStats();
  const finalRank = tigFinalRank(tf);
  const nTeams = MAX_PLACE || Object.keys(TEAMS).length;

  const W=1080, CH=156, GAP=20;
  const H = 370 + tg.length*(CH+GAP) + 74 + 340;
  const c=document.createElement("canvas"); c.width=W; c.height=H;
  const x=c.getContext("2d");

  // Soft modern gradient background + subtle decorative circles
  const bgGrad = x.createLinearGradient(0,0,W,H);
  bgGrad.addColorStop(0, IC.bgTop);
  bgGrad.addColorStop(1, IC.bgBot);
  x.fillStyle = bgGrad;
  x.fillRect(0,0,W,H);

  x.save();
  x.fillStyle = "rgba(31,128,74,0.06)";
  x.beginPath(); x.arc(W-80, 440, 260, 0, Math.PI*2); x.fill();
  x.beginPath(); x.arc(100, H-220, 240, 0, Math.PI*2); x.fill();
  x.restore();

  // Hero Header Card (Rounded floating dark green card)
  const hx=48, hy=44, hw=W-96, hh=290;
  x.save();
  x.shadowColor = "rgba(18,34,28,0.16)";
  x.shadowBlur = 32;
  x.shadowOffsetY = 12;
  const hGrad = x.createLinearGradient(hx, hy, hx+hw, hy+hh);
  hGrad.addColorStop(0, "#13261f");
  hGrad.addColorStop(1, "#1e3d31");
  x.fillStyle = hGrad;
  rr(x, hx, hy, hw, hh, 34);
  x.fill();
  x.restore();

  // Subtle gold accent strip inside header bottom
  x.save();
  rr(x, hx, hy, hw, hh, 34);
  x.clip();
  x.fillStyle = IC.marker;
  x.fillRect(hx, hy+hh-10, hw, 10);
  // Decorative pitch circle watermark on right of header
  x.strokeStyle = "rgba(255,255,255,0.06)";
  x.lineWidth = 6;
  x.beginPath(); x.arc(hx+hw-110, hy+hh/2, 130, 0, Math.PI*2); x.stroke();
  x.restore();

  // Top Pill inside Header
  const tagTxt = [T.name, String(TY), T.category].filter(Boolean).join(" · ").toUpperCase();
  x.font = `700 20px ${BF}`;
  const tagW = x.measureText(tagTxt).width + 32;
  x.fillStyle = "rgba(255,255,255,0.12)";
  rr(x, hx+40, hy+34, tagW, 38, 999);
  x.fill();
  x.fillStyle = IC.marker;
  x.fillText(tagTxt, hx+56, hy+60);

  // Team Name
  x.fillStyle = "#ffffff";
  x.fillText(fit(x, TIG, hw-290, 82, 800, CF), hx+40, hy+152);

  // Venue & Date line
  x.fillStyle = "#b7cbc3";
  x.font = `500 25px ${BF}`;
  x.fillText([T.category, `${GAME_MIN} Min.`, FORMAT].filter(Boolean).join(" · "), hx+40, hy+202);

  // Bottom Status Line in Header
  x.fillStyle = "#e3efe9";
  x.font = `600 25px ${BF}`;
  const statusLine = LANG==="en"
    ? (finalRank ? `🏆 Final Rank ${finalRank} of ${nTeams} Teams` : `Group ${OWN_GROUP} · Current Rank ${tf.rank}${tf.resolved ? " (confirmed)" : " (provisional)"}`)
    : (finalRank ? `🏆 Schlussrang ${finalRank} von ${nTeams} Teams` : `Gruppe ${OWN_GROUP} · Aktuell Rang ${tf.rank}${tf.resolved ? " (definitiv)" : " (provisorisch)"}`);
  x.fillText(statusLine, hx+40, hy+246);

  // Right Rank / Trophy Badge in Header
  const bxW = 190, bxH = 164, bxX = hx+hw-bxW-36, bxY = hy+62;
  x.fillStyle = finalRank && finalRank <= 3 ? IC.marker : "rgba(255,255,255,0.10)";
  rr(x, bxX, bxY, bxW, bxH, 26);
  x.fill();
  x.textAlign = "center";
  x.fillStyle = finalRank && finalRank <= 3 ? IC.markerInk : "#a8beb5";
  x.font = `700 20px ${BF}`;
  x.fillText(LANG==="en" ? (finalRank ? "FINAL RANK" : `GROUP ${OWN_GROUP}`) : (finalRank ? "SCHLUSSRANG" : `GRUPPE ${OWN_GROUP}`), bxX+bxW/2, bxY+42);
  x.fillStyle = finalRank && finalRank <= 3 ? IC.markerInk : "#ffffff";
  x.font = `800 76px ${CF}`;
  x.fillText(`${finalRank || tf.rank}.`, bxX+bxW/2, bxY+118);
  x.fillStyle = finalRank && finalRank <= 3 ? IC.markerInk : IC.marker;
  x.font = `700 19px ${BF}`;
  x.fillText(LANG==="en" ? (finalRank ? (finalRank<=3 ? "PODIUM! 🏆" : "PLACE") : (tf.resolved ? "CONFIRMED" : "PROV.")) : (finalRank ? (finalRank<=3 ? "PODEST! 🏆" : "PLATZ") : (tf.resolved ? "DEFINITIV" : "PROV.")), bxX+bxW/2, bxY+148);
  x.textAlign = "left";

  // Games List
  let y = 374;
  tg.forEach(g=>{
    if(tf.path.length && tf.path[0].g.id === g.id){
      // Divider pill for Knockout & Final Round
      const divTxt = `K.O.- & FINALRUNDE · ${tf.resolved ? "DEFINITIV" : "PROVISORISCH"}`;
      x.font = `700 21px ${BF}`;
      const dw = x.measureText(divTxt).width + 36;
      x.fillStyle = "rgba(18,34,28,0.08)";
      rr(x, (W-dw)/2, y+6, dw, 38, 999);
      x.fill();
      x.fillStyle = IC.muted;
      x.textAlign = "center";
      x.fillText(divTxt, W/2, y+32);
      x.textAlign = "left";
      y += 66;
    }

    const sw = isTigSecond(g);
    const r = RES[g.id];
    const isSaved = r && r.saved;
    const fGoals = r ? (sw ? r.b : r.a) : null;
    const aGoals = r ? (sw ? r.a : r.b) : null;

    // Outcome determination
    let outcome = "open"; // open | live | win | draw | loss
    if(r && !isSaved) outcome = "live";
    else if(isSaved){
      if(!g.grp && r.pen){
        const tigWon = (sw && r.pen==="b") || (!sw && r.pen==="a");
        outcome = tigWon ? "win" : "loss";
      } else {
        outcome = fGoals > aGoals ? "win" : fGoals < aGoals ? "loss" : "draw";
      }
    }

    // Card Background with soft shadow
    x.save();
    x.shadowColor = "rgba(18,34,28,0.06)";
    x.shadowBlur = 20;
    x.shadowOffsetY = 6;
    x.fillStyle = IC.card;
    rr(x, 48, y, W-96, CH, 26);
    x.fill();
    x.restore();

    // Left colored accent bar by outcome
    const barCol = outcome==="win" ? IC.win : outcome==="loss" ? IC.loss : outcome==="live" ? IC.loss : outcome==="draw" ? IC.draw : "rgba(18,34,28,0.12)";
    x.save();
    rr(x, 48, y, W-96, CH, 26);
    x.clip();
    x.fillStyle = barCol;
    x.fillRect(48, y, 10, CH);
    x.restore();

    // Time Block
    x.fillStyle = IC.ink;
    x.font = `800 52px ${CF}`;
    x.fillText(g.t, 84, y+76);
    x.fillStyle = IC.muted;
    x.font = `600 20px ${BF}`;
    x.fillText(g.grp ? `Spiel ${g.nr}` : `Nr. ${g.nr}`, 86, y+112);

    // Field & Phase Pill
    const px = 232, py = y+24;
    const pTxt = `Feld ${g.f} · ${g.grp ? `Gruppe ${g.grp}` : g.label}`;
    x.font = `700 22px ${BF}`;
    const pw = x.measureText(pTxt).width + 28;
    x.fillStyle = g.f===1 ? IC.g1Soft : IC.g2Soft;
    rr(x, px, py, pw, 36, 999);
    x.fill();
    x.fillStyle = g.f===1 ? IC.g1 : IC.g2;
    x.fillText(pTxt, px+14, py+25);

    // Home/Away subtle hint
    const roleTxt = LANG==="en" ? (sw ? "Away" : "Home · Kick-off") : (sw ? "Auswärts" : "Heim · Anstoss");
    x.fillStyle = IC.muted;
    x.font = `600 20px ${BF}`;
    x.fillText(roleTxt, px + pw + 14, py+25);

    // Opponent Name
    const oppName = sw ? labelOf(g,"a") : labelOf(g,"b");
    x.fillStyle = IC.ink;
    x.fillText(fit(x, `vs. ${oppName}`, 520, 35, 700, BF), px, y+114);

    // Score Pill on Right
    const spW = 196, spH = 104, spX = W-48-spW-24, spY = y+(CH-spH)/2;
    const spBg = outcome==="win" ? IC.winSoft : outcome==="loss" ? IC.lossSoft : outcome==="live" ? IC.lossSoft : outcome==="draw" ? IC.drawSoft : "rgba(18,34,28,0.05)";
    const spCol = outcome==="win" ? IC.win : outcome==="loss" ? IC.loss : outcome==="live" ? IC.loss : outcome==="draw" ? IC.ink : IC.none;
    x.fillStyle = spBg;
    rr(x, spX, spY, spW, spH, 22);
    x.fill();

    const scoreTxt = r ? `${fGoals} : ${aGoals}` : "– : –";
    const subTxt = LANG==="en"
      ? (outcome==="live" ? "LIVE" : (isSaved && r.pen ? "on pens" : (outcome==="win" ? "WIN" : outcome==="draw" ? "DRAW" : outcome==="loss" ? "LOSS" : "OPEN")))
      : (outcome==="live" ? "LIVE" : (isSaved && r.pen ? "n. Penalty" : (outcome==="win" ? "SIEG" : outcome==="draw" ? "REMIS" : outcome==="loss" ? "NIEDERL." : "OFFEN")));

    x.textAlign = "center";
    x.fillStyle = spCol;
    x.font = `800 62px ${CF}`;
    x.fillText(scoreTxt, spX+spW/2, spY+64);
    x.font = `700 18px ${BF}`;
    x.fillText(subTxt, spX+spW/2, spY+90);
    x.textAlign = "left";

    y += CH + GAP;
  });

  // Summary Section
  y += 14;
  x.fillStyle = IC.ink;
  x.font = `800 38px ${CF}`;
  x.fillText(LANG==="en" ? "TOURNAMENT SUMMARY" : "TURNIER-BILANZ", 52, y+34);

  const d = s.gf - s.ga;
  x.textAlign = "right";
  x.fillStyle = IC.muted;
  x.font = `600 23px ${BF}`;
  x.fillText(LANG==="en" ? (s.sp ? `${s.sp} of ${tg.length} matches played · GD ${d>0?"+"+d:d}` : "No results saved yet") : (s.sp ? `${s.sp} von ${tg.length} Spielen gespielt · TD ${d>0?"+"+d:d}` : "Noch keine Resultate gespeichert"), W-52, y+34);
  x.textAlign = "left";

  const tiles = [
    ["SIEGE", s.w, IC.win, IC.winSoft],
    ["UNENTSCH.", s.d, IC.ink, "rgba(255,255,255,0.88)"],
    ["NIEDERL.", s.l, IC.loss, s.l>0 ? IC.lossSoft : "rgba(255,255,255,0.88)"],
    ["TORE", `${s.gf}:${s.ga}`, IC.ink, "rgba(255,255,255,0.88)"]
  ];
  const tw = (W - 96 - 48) / 4;
  tiles.forEach(([lbl, val, col, bg], i)=>{
    const tx = 48 + i*(tw+16), ty = y+54;
    x.save();
    x.shadowColor = "rgba(18,34,28,0.05)";
    x.shadowBlur = 16;
    x.shadowOffsetY = 4;
    x.fillStyle = bg;
    rr(x, tx, ty, tw, 148, 24);
    x.fill();
    x.restore();

    x.textAlign = "center";
    x.fillStyle = col;
    x.font = `800 ${i===3?58:72}px ${CF}`;
    x.fillText(String(val), tx+tw/2, ty+92);
    x.fillStyle = IC.muted;
    x.font = `700 19px ${BF}`;
    x.fillText(lbl, tx+tw/2, ty+128);
  });

  // Clean Footer
  x.textAlign = "center";
  x.fillStyle = IC.muted;
  x.font = `600 22px ${BF}`;
  x.fillText([TIG, T.category, T.name].filter(Boolean).join(" · "), W/2, y+254);
  x.textAlign = "left";

  return c;
}

async function makeImage(){
  const out = document.getElementById("expOut");
  out.innerHTML = `<p class="expmsg">${tr("creatingImg")}</p>`;
  try{await Promise.all([document.fonts.load(`800 60px "Barlow Condensed"`),document.fonts.load(`700 30px "Plus Jakarta Sans"`)])}catch(e){}
  const c = drawImage(), url = c.toDataURL("image/png"), blob = await new Promise(r=>c.toBlob(r,"image/png"));
  const file = new File([blob], `${T.slug}.png`, {type:"image/png"});
  const canShare = navigator.canShare && navigator.canShare({files:[file]});

  out.innerHTML = `
    <img class="exppre" src="${url}" alt="Resultate ${esc(TEAM_SHORT)}">
    <div style="display:grid;gap:8px">
      <button class="btn-save" id="shareNowBtn">${canShare ? tr("shareImgBtn") : tr("dlImgBtn")}</button>
      <button class="btn-clear" id="copyTxtBtn" style="padding:11px;font-weight:700;color:var(--ink)">${tr("copyWaBtn")}</button>
    </div>
    <p class="expmsg" id="expMsg">${tr("shareTip")}</p>
  `;

  document.getElementById("shareNowBtn").onclick = async()=>{
    if(canShare){
      try{ await navigator.share({files:[file], title:`${TIG} · ${T.name}`}); return; }catch(e){}
    }
    const a = document.createElement("a");
    a.href = url; a.download = `${T.slug}.png`; a.click();
  };

  document.getElementById("copyTxtBtn").onclick = async()=>{
    const tg = tigGames(), tf = tigFinal();
    const lines = [
      `⚽ *${TIG}* – ${T.name} ${TY}`,
      `📍 ${T.category ? T.category + " · " : ""}Gruppe ${OWN_GROUP} (Rang ${tf.rank}${tf.resolved?"":" prov."})`,
      ``
    ];
    tg.forEach(g=>{
      if(tf.path.length && tf.path[0].g.id===g.id) lines.push(`*K.o.- & Finalrunde:*`);
      const sw = isTigSecond(g), r = RES[g.id];
      const opp = sw ? labelOf(g,"a") : labelOf(g,"b");
      const sc = r ? (sw ? `*${r.b}:${r.a}*` : `*${r.a}:${r.b}*`) + (r.saved ? "" : " (live)") : "offen";
      lines.push(`• ${g.t} Uhr (Feld ${g.f}) vs. ${opp} → ${sc}`);
    });
    const txt = lines.join("\n");
    try{
      await navigator.clipboard.writeText(txt);
      document.getElementById("expMsg").textContent = tr("copiedWa");
    }catch(e){
      document.getElementById("expMsg").textContent = tr("copyErr");
    }
  };
}

/* =========================================================
   COACH-REPORT: ALLE FAKTEN, RESULTATE & EINSATZZEITEN
   ========================================================= */
function computePlayerReport(){
  const tg = tigGames();
  const data = {};
  SQUAD.forEach(p => {
    data[p] = { name: p, totalMin: 0, gkMin: 0, fieldMin: 0, gamesPlayed: 0, perGame: {} };
  });

  tg.forEach(g => {
    const c = CAR[g.id];
    SQUAD.forEach(p => data[p].perGame[g.id] = { min: 0, gk: false });

    if(c && (c.lastTickMs || 0) > 0){
      SQUAD.forEach(p => {
        const fMin = Math.round((c.fieldMs && c.fieldMs[p] || 0) / 60000);
        const gMin = Math.round((c.gkMs && c.gkMs[p] || 0) / 60000);
        const tot = fMin + gMin;
        data[p].fieldMin += fMin;
        data[p].gkMin += gMin;
        data[p].totalMin += tot;
        data[p].perGame[g.id] = { min: tot, gk: gMin > 0 };
        if(tot > 0) data[p].gamesPlayed++;
      });
      return;
    }

    const plan = getGamePlan(g.id);
    const sp = getSplitObj(plan.split);
    const playedInGame = new Set();

    plan.blocks.forEach((blk, bIdx) => {
      const dur = sp.mins[bIdx] || 0;
      if(!blk) return;
      Object.entries(blk).forEach(([slotId, p]) => {
        if(!data[p]) return;
        data[p].totalMin += dur;
        data[p].perGame[g.id].min += dur;
        if(slotId === "gk"){
          data[p].gkMin += dur;
          data[p].perGame[g.id].gk = true;
        } else {
          data[p].fieldMin += dur;
        }
        playedInGame.add(p);
      });
    });

    playedInGame.forEach(p => { data[p].gamesPlayed++; });
  });

  return Object.values(data).sort((a,b) => (b.totalMin - a.totalMin) || a.name.localeCompare(b.name));
}

function drawCoachReportImage(){
  const tg = tigGames(), tf = tigFinal(), s = tigStats();
  const groupGames = tg.filter(g => !!g.grp);
  const finalGames = tg.filter(g => !g.grp);
  const players = computePlayerReport();
  const tblA = groupTable(OWN_GROUP);
  const finalRank = tigFinalRank(tf);
  const nTeams = MAX_PLACE || Object.keys(TEAMS).length;

  const W = 1080;
  // Chronological Sections height calculation:
  // Header: 260
  // 1. Vorrunde (3 games): 68 + groupGames.length * 80
  // 2. Tabelle eigene Gruppe: 72 + 46 + Teams * 52
  // 3. Finalrunde (1 game): 72 + finalGames.length * 80
  // 4. Einsatzzeiten pro Spieler: 76 + 50 + players.length * 60
  // Footer: 90
  const H = 260
    + (68 + groupGames.length*92)
    + (72 + 46 + tblA.rows.length*52)
    + (72 + finalGames.length*92)
    + (76 + 50 + players.length*60)
    + 100;
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const x = c.getContext("2d");

  x.fillStyle = "#eef3f0";
  x.fillRect(0,0,W,H);

  // Header Banner
  x.fillStyle = "#13261f";
  x.fillRect(0,0,W,230);
  x.fillStyle = IC.marker;
  x.fillRect(0,220,W,10);

  x.fillStyle = IC.marker;
  x.font = `700 21px ${BF}`;
  x.fillText(LANG==="en" ? "COACH EVALUATION & TOURNAMENT LOG" : "COACH-AUSWERTUNG & TURNIERPROTOKOLL", 56, 58);

  x.fillStyle = "#ffffff";
  x.font = `800 68px ${CF}`;
  x.fillText(fit(x, `${TIG} · ${T.name}`, W-112, 68, 800, CF), 56, 128);

  x.fillStyle = "#bfd1c9";
  x.font = `500 24px ${BF}`;
  const subHead = finalRank
    ? `${DATE_DE} · Schlussrang ${finalRank}. von ${nTeams} · Bilanz ${s.w}S / ${s.d}U / ${s.l}N · Tore ${s.gf}:${s.ga}`
    : `${DATE_DE} · Gruppe ${OWN_GROUP} Rang ${tf.rank} · Bilanz ${s.w}S / ${s.d}U / ${s.l}N · Tore ${s.gf}:${s.ga}`;
  x.fillText(subHead, 56, 178);

  let y = 265;

  function drawGameRow(g){
    const sw = isTigSecond(g), r = RES[g.id];
    const opp = sw ? labelOf(g,"a") : labelOf(g,"b");
    const fG = r ? (sw ? r.b : r.a) : null;
    const aG = r ? (sw ? r.a : r.b) : null;
    const plan = getGamePlan(g.id);
    const sp = getSplitObj(plan.split);

    x.fillStyle = "#ffffff";
    rr(x, 56, y, W-112, 82, 18);
    x.fill();

    // Left: Time
    x.fillStyle = IC.ink;
    x.font = `800 38px ${CF}`;
    x.fillText(g.t, 80, y+53);

    // Middle: 2 clean stacked lines (Top: Field & Phase pill, Bottom: Opponent name)
    const mx = 175;
    const metaTxt = `Feld ${g.f} · ${g.grp ? "Gruppe " + g.grp + " · Spiel " + g.nr : g.label}`;
    x.fillStyle = IC.muted;
    x.font = `600 18px ${BF}`;
    x.fillText(metaTxt, mx, y+31);

    x.fillStyle = IC.ink;
    x.fillText(fit(x, `vs. ${opp}`, 530, 24, 700, BF), mx, y+63);

    // Right: Shift rhythm badge + Score cleanly separated
    x.textAlign = "right";
    x.fillStyle = "#1e7e48";
    x.font = `700 17px ${BF}`;
    x.fillText(`⏱ ${sp.label}`, W-205, y+47);

    const scTxt = r ? `${fG} : ${aG}${r.pen ? " n.P." : ""}` : "– : –";
    x.fillStyle = r && r.saved ? IC.ink : IC.muted;
    x.font = `800 40px ${CF}`;
    x.fillText(scTxt, W-80, y+54);
    x.textAlign = "left";

    y += 92;
  }

  // 1. HAUPTRUNDE (GRUPPE A)
  x.fillStyle = IC.ink;
  x.font = `800 36px ${CF}`;
  x.fillText(`1. HAUPTRUNDE · GRUPPE ${OWN_GROUP}`.toUpperCase(), 56, y+30);
  y += 48;
  groupGames.forEach(drawGameRow);

  y += 22;

  // 2. ABSCHLUSSTABELLE GRUPPE A
  x.fillStyle = IC.ink;
  x.font = `800 36px ${CF}`;
  x.fillText(`2. TABELLE GRUPPE ${OWN_GROUP}`.toUpperCase(), 56, y+30);
  y += 48;

  x.fillStyle = "#ffffff";
  rr(x, 56, y, W-112, 46 + tblA.rows.length*52, 20);
  x.fill();

  x.fillStyle = IC.muted;
  x.font = `700 19px ${BF}`;
  x.fillText("RANG / TEAM", 84, y+30);
  x.textAlign = "center";
  ["SP","S","U","N","TORE","TD","PKT"].forEach((colH, idx) => {
    x.fillText(colH, 620 + idx*62, y+30);
  });
  x.textAlign = "left";
  y += 44;

  tblA.rows.forEach((row, i) => {
    const isMe = row.n === TIG;
    if(isMe){
      x.fillStyle = "rgba(245,209,40,0.28)";
      x.fillRect(64, y+2, W-128, 46);
    }
    x.fillStyle = IC.ink;
    x.font = `${isMe?"800":"600"} 22px ${BF}`;
    x.fillText(`${i+1}.  ${fit(x, row.n, 480, 22, isMe?700:500, BF)}`, 84, y+33);

    const d = row.gf - row.ga;
    const vals = [row.sp, row.w, row.d, row.l, `${row.gf}:${row.ga}`, d>0?"+"+d:d, row.pts];
    x.textAlign = "center";
    vals.forEach((v, idx) => {
      x.font = idx===6 ? `800 28px ${CF}` : `600 21px ${BF}`;
      x.fillText(String(v), 620 + idx*62, y+33);
    });
    x.textAlign = "left";
    y += 52;
  });

  y += 24;

  // 3. FINALRUNDE
  x.fillStyle = IC.ink;
  x.font = `800 36px ${CF}`;
  const finSub = finalRank ? ` · SCHLUSSRANG ${finalRank}.` : ` · ${tf.resolved ? "DEFINITIV" : "PROVISORISCH"}`;
  x.fillText(`3. FINALRUNDE${finSub}`, 56, y+30);
  y += 48;
  finalGames.forEach(drawGameRow);

  y += 26;

  // 4. EINSATZZEITEN PRO SPIELER
  x.fillStyle = IC.ink;
  x.font = `800 36px ${CF}`;
  x.fillText(LANG==="en" ? "4. PLAYING TIME PER PLAYER (MINUTES)" : "4. EINSATZZEITEN PRO SPIELER (MINUTEN)", 56, y+30);
  y += 48;

  x.fillStyle = "#ffffff";
  rr(x, 56, y, W-112, 50 + players.length*60, 22);
  x.fill();

  // Table Header
  x.fillStyle = IC.muted;
  x.font = `700 18px ${BF}`;
  x.fillText(LANG==="en" ? "PLAYER" : "SPIELER", 84, y+32);
  x.textAlign = "center";
  const colStep = tg.length > 4 ? 86 : 105;
  const colStart = tg.length > 4 ? 310 : 330;
  tg.forEach((g, i) => {
    x.fillText(g.t, colStart + i*colStep, y+32);
  });
  x.fillText(LANG==="en" ? "FIELD" : "FELD", 770, y+32);
  x.fillText(LANG==="en" ? "GK" : "TOR", 865, y+32);
  x.fillText("TOTAL", 965, y+32);
  x.textAlign = "left";
  y += 48;

  const maxMin = Math.max(...players.map(p=>p.totalMin), 1);

  players.forEach((p, idx) => {
    if(idx % 2 === 1){
      x.fillStyle = "rgba(18,34,28,0.03)";
      x.fillRect(64, y, W-128, 58);
    }

    // Player Name
    x.fillStyle = IC.ink;
    x.font = `700 24px ${BF}`;
    x.fillText(p.name, 84, y+38);

    // Per-game minutes
    x.textAlign = "center";
    tg.forEach((g, gi) => {
      const pg = p.perGame[g.id];
      const cx = colStart + gi*colStep;
      if(pg && pg.min > 0){
        x.fillStyle = pg.gk ? "rgba(245,209,40,0.38)" : "rgba(31,128,74,0.12)";
        rr(x, cx-36, y+11, 72, 36, 10);
        x.fill();
        x.fillStyle = IC.ink;
        x.font = `700 20px ${BF}`;
        x.fillText(`${pg.min}'${pg.gk?" 🧤":""}`, cx, y+36);
      } else {
        x.fillStyle = "#b0bcb7";
        x.font = `500 20px ${BF}`;
        x.fillText("–", cx, y+36);
      }
    });

    // Field mins
    x.fillStyle = IC.muted;
    x.font = `600 21px ${BF}`;
    x.fillText(`${p.fieldMin}'`, 770, y+37);

    // GK mins
    x.fillStyle = p.gkMin > 0 ? "#9a7b00" : IC.muted;
    x.font = `700 21px ${BF}`;
    x.fillText(p.gkMin > 0 ? `${p.gkMin}'` : "–", 865, y+37);

    // Total mins pill
    x.fillStyle = p.totalMin > 0 ? "#13261f" : "rgba(18,34,28,0.1)";
    rr(x, 922, y+10, 86, 38, 12);
    x.fill();
    x.fillStyle = p.totalMin > 0 ? IC.marker : IC.muted;
    x.font = `800 26px ${CF}`;
    x.fillText(`${p.totalMin} ${tr("minUnit")}`, 965, y+37);

    x.textAlign = "left";
    y += 60;
  });

  // Footer
  x.textAlign = "center";
  x.fillStyle = IC.muted;
  x.font = `600 20px ${BF}`;
  x.fillText(`🧤 = Einsatz als Torwart · Erstellt mit ${TEAM_SHORT} Coach App`, W/2, y+44);
  x.textAlign = "left";

  return c;
}

function buildCoachReportText(){
  const tg = tigGames(), tf = tigFinal(), s = tigStats(), tblA = groupTable(OWN_GROUP);
  const groupGames = tg.filter(g => !!g.grp);
  const finalGames = tg.filter(g => !g.grp);
  const players = computePlayerReport();
  const fmtG = g => {
    const sw = isTigSecond(g), r = RES[g.id];
    const opp = sw ? labelOf(g,"a") : labelOf(g,"b");
    const sc = r ? (sw ? `${r.b}:${r.a}` : `${r.a}:${r.b}`) + (r.pen ? " n.P." : "") : "offen";
    const sp = getSplitObj(getGamePlan(g.id).split);
    return `• ${g.t} (F${g.f}, ${g.grp?"Gr. "+g.grp:g.label}) vs. ${opp}: *${sc}* [Blöcke: ${sp.label}]`;
  };
  const lines = [
    `📊 *TURNIER-PROTOKOLL: ${TIG}*`,
    [T.name, T.category].filter(Boolean).join(" · "),
    `Bilanz: ${s.w}S / ${s.d}U / ${s.l}N · Tore: ${s.gf}:${s.ga}`,
    ``,
    `*1. HAUPTRUNDE · GRUPPE ${OWN_GROUP}*`,
    ...groupGames.map(fmtG),
    ``,
    `*2. TABELLE GRUPPE ${OWN_GROUP}*`,
    ...tblA.rows.map((r, i) => `${i+1}. ${r.n} – ${r.pts} Pkt (${r.gf}:${r.ga})`),
    ``,
    `*3. K.O.- & FINALRUNDE*`,
    ...finalGames.map(fmtG),
    ``,
    `*4. EINSATZZEITEN PRO SPIELER*`
  ];
  players.forEach(p => {
    const perG = tg.map(g => `${g.t}: ${p.perGame[g.id].min}'${p.perGame[g.id].gk?"(TW)":""}`).join(", ");
    lines.push(`• *${p.name}: ${p.totalMin} Min* (Feld ${p.fieldMin}', TW ${p.gkMin}') → ${perG}`);
  });

  return lines.join("\n");
}

function buildCoachCSV(){
  const tg = tigGames();
  const players = computePlayerReport();
  const header = LANG==="en"
    ? ["Player", ...tg.map(g=>`${g.t} (min)`), "Field (min)", "Goalie (min)", "Total (min)"]
    : ["Spieler", ...tg.map(g=>`${g.t} (Min)`), "Feld (Min)", "Torwart (Min)", "Total (Min)"];
  const rows = [header.join(";")];
  players.forEach(p => {
    rows.push([
      p.name,
      ...tg.map(g => p.perGame[g.id].min),
      p.fieldMin,
      p.gkMin,
      p.totalMin
    ].join(";"));
  });
  return rows.join("\n");
}

async function openCoachReport(){
  document.getElementById("expBody").innerHTML = `<h2>${tr("repTitle")}</h2><p class="modal-sub">${tr("repSub")}</p><div id="repOut"><p class="expmsg">${tr("repCreating")}</p></div>`;
  exp.showModal();
  try{await Promise.all([document.fonts.load(`800 60px "Barlow Condensed"`),document.fonts.load(`700 30px "Plus Jakarta Sans"`)])}catch(e){}
  const c = drawCoachReportImage();
  const url = c.toDataURL("image/png");
  const blob = await new Promise(r=>c.toBlob(r,"image/png"));
  const file = new File([blob], `${T.slug}-report.png`, {type:"image/png"});
  const canShare = navigator.canShare && navigator.canShare({files:[file]});

  const out = document.getElementById("repOut");
  out.innerHTML = `
    <img class="exppre" src="${url}" alt="Coach Turnier-Report">
    <div style="display:grid;gap:8px">
      <button class="btn-save" id="repShareBtn">${canShare ? tr("repShareBtn") : tr("repDlBtn")}</button>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
        <button class="btn-clear" id="repTxtBtn" style="padding:11px;font-weight:700;color:var(--ink)">${tr("repTxtBtn")}</button>
        <button class="btn-clear" id="repCsvBtn" style="padding:11px;font-weight:700;color:var(--ink)">${tr("repCsvBtn")}</button>
      </div>
    </div>
    <p class="expmsg" id="repMsg">${tr("repTip")}</p>
  `;

  document.getElementById("repShareBtn").onclick = async()=>{
    if(canShare){
      try{ await navigator.share({files:[file], title:`${TIG} · Turnier-Report`}); return; }catch(e){}
    }
    const a = document.createElement("a");
    a.href = url; a.download = `${T.slug}-report.png`; a.click();
  };

  document.getElementById("repTxtBtn").onclick = async()=>{
    try{
      await navigator.clipboard.writeText(buildCoachReportText());
      document.getElementById("repMsg").textContent = tr("repCopied");
    }catch(e){
      document.getElementById("repMsg").textContent = tr("repCopyErr");
    }
  };

  document.getElementById("repCsvBtn").onclick = ()=>{
    const csvBlob = new Blob(["\uFEFF" + buildCoachCSV()], {type:"text/csv;charset=utf-8;"});
    const csvUrl = URL.createObjectURL(csvBlob);
    const a = document.createElement("a");
    a.href = csvUrl; a.download = `${T.slug}-einsatzzeiten.csv`; a.click();
    setTimeout(()=>URL.revokeObjectURL(csvUrl), 2000);
  };
};



/* =========================================================
   TRAINEREINSTELLUNG
   ========================================================= */
const coachDlg = document.getElementById("coachDlg");
function drawCoachSettings(){
  const warnOpts = [
    {val:20, lbl:"20s"},
    {val:15, lbl:"15s"},
    {val:30, lbl:"30s"},
    {val:0,  lbl:LANG==="en"?"Off":"Aus"}
  ];
  const vibOpts = [
    {val:true,  lbl:LANG==="en"?"🔔 On":"🔔 An"},
    {val:false, lbl:LANG==="en"?"🔕 Off":"🔕 Aus"}
  ];
  document.getElementById("coachBody").innerHTML = `
    <h2>${esc(tr("coachTitle"))}</h2>
    <p class="modal-sub">${esc(tr("coachSub"))}</p>

    <div class="cset-sec">
      <span class="cset-lbl">${esc(tr("csetMode"))}</span>
      <div class="cset-grid2">
        <button type="button" class="cset-opt" data-cset-mode="blocks" aria-pressed="${SUB_MODE==="blocks"}">${esc(tr("modeTeamBlocks"))}</button>
        <button type="button" class="cset-opt" data-cset-mode="carousel" aria-pressed="${SUB_MODE==="carousel"}">${esc(tr("modeRolling"))}</button>
      </div>
    </div>

    <div class="cset-sec">
      <span class="cset-lbl">${esc(tr("csetSplit"))}</span>
      <div class="cset-grid4">
        ${SPLITS.map(sp => `<button type="button" class="cset-opt" data-cset-split="${sp.id}" aria-pressed="${DEFAULT_SPLIT_ID===sp.id}">⏱ ${esc(splitLabel(sp))}</button>`).join("")}
      </div>
    </div>

    <div class="cset-sec">
      <span class="cset-lbl">${esc(tr("csetCar"))}</span>
      <div class="cset-grid4">
        ${CAR_SCHEDULES.map(cs => `<button type="button" class="cset-opt" data-cset-car="${cs.id}" aria-pressed="${CAR_SCHED_ID===cs.id}">${esc(carSchedLabel(cs))}</button>`).join("")}
      </div>
    </div>

    <div class="cset-sec">
      <span class="cset-lbl">${esc(tr("csetWarn"))}</span>
      <div class="cset-grid4">
        ${warnOpts.map(w => `<button type="button" class="cset-opt" data-cset-warn="${w.val}" aria-pressed="${PRE_WARN_SEC===w.val}">${esc(w.lbl)}</button>`).join("")}
      </div>
    </div>

    <div class="cset-sec">
      <span class="cset-lbl">${esc(tr("csetVib"))}</span>
      <div class="cset-grid2">
        ${vibOpts.map(v => `<button type="button" class="cset-opt" data-cset-vib="${v.val}" aria-pressed="${VIB_ENABLED===v.val}">${esc(v.lbl)}</button>`).join("")}
      </div>
    </div>

    <div class="cset-sec">
      <span class="cset-lbl">${esc(tr("csetLang"))}</span>
      <div class="cset-grid2">
        <button type="button" class="cset-opt" data-cset-lang="de" aria-pressed="${LANG==="de"}">🇨🇭 Deutsch</button>
        <button type="button" class="cset-opt" data-cset-lang="en" aria-pressed="${LANG==="en"}">🇬🇧 English</button>
      </div>
    </div>

    <div class="cset-sec">
      <span class="cset-lbl">${esc(tr("csetTheme"))}</span>
      <div class="cset-grid2">
        <button type="button" class="cset-opt" data-cset-theme="light" aria-pressed="${(document.documentElement.getAttribute("data-theme")||"")==="light"}">☀️ ${LANG==="en"?"Light":"Hell"}</button>
        <button type="button" class="cset-opt" data-cset-theme="dark" aria-pressed="${(document.documentElement.getAttribute("data-theme")||"")==="dark"}">🌙 ${LANG==="en"?"Dark":"Dunkel"}</button>
      </div>
    </div>

    <button type="button" class="btn-save" id="coachSaveCloseBtn">${esc(tr("csetDone"))}</button>
  `;

  const cb = document.getElementById("coachBody");
  cb.querySelectorAll("[data-cset-mode]").forEach(btn=>{
    btn.onclick = ()=>{
      SUB_MODE = btn.dataset.csetMode;
      tmrMode = SUB_MODE;
      localStorage.setItem(P+"_sub_mode", SUB_MODE);
      renderSubModeBar();
      renderList();
      drawCoachSettings();
    };
  });
  cb.querySelectorAll("[data-cset-split]").forEach(btn=>{
    btn.onclick = ()=>{
      DEFAULT_SPLIT_ID = btn.dataset.csetSplit;
      localStorage.setItem(P+"_def_split", DEFAULT_SPLIT_ID);
      drawCoachSettings();
    };
  });
  cb.querySelectorAll("[data-cset-car]").forEach(btn=>{
    btn.onclick = ()=>{
      CAR_SCHED_ID = btn.dataset.csetCar;
      localStorage.setItem(P+"_car_sched", CAR_SCHED_ID);
      drawCoachSettings();
    };
  });
  cb.querySelectorAll("[data-cset-warn]").forEach(btn=>{
    btn.onclick = ()=>{
      PRE_WARN_SEC = Number(btn.dataset.csetWarn);
      localStorage.setItem(P+"_pre_warn", String(PRE_WARN_SEC));
      drawCoachSettings();
    };
  });
  cb.querySelectorAll("[data-cset-vib]").forEach(btn=>{
    btn.onclick = ()=>{
      VIB_ENABLED = btn.dataset.csetVib === "true";
      localStorage.setItem(P+"_vib_on", VIB_ENABLED ? "1" : "0");
      drawCoachSettings();
    };
  });
  cb.querySelectorAll("[data-cset-lang]").forEach(btn=>{
    btn.onclick = ()=>{
      LANG = btn.dataset.csetLang;
      localStorage.setItem(P+"_lang", LANG);
      applyLang();
      renderSubModeBar();
      renderList();
      drawCoachSettings();
    };
  });
  cb.querySelectorAll("[data-cset-theme]").forEach(btn=>{
    btn.onclick = ()=>{
      const th = btn.dataset.csetTheme;
      localStorage.setItem(P+"_theme", th);
      applyTheme(th);
      drawCoachSettings();
    };
  });
  document.getElementById("coachSaveCloseBtn").onclick = ()=>coachDlg.close();
}


document.getElementById("coachClose").onclick = ()=>coachDlg.close();
coachDlg.addEventListener("click", e=>{ if(e.target===coachDlg) coachDlg.close(); });

/* Reset All Data */
async function resetAllTournamentData(){
  if(await ask(tr("askResetAll"),tr("askResetAllBtn"))){
    // Geteilte Resultate bleiben bestehen (zurücksetzen nur im Admin)
    if(!SHARED){ RES={}; PEN={}; saveRes(); savePen(); }
    // Geteilte Aufstellungen bleiben bestehen (sonst wären sie auch auf den Geräten der anderen Trainer weg)
    TIM={}; CAR={}; saveTim(); saveCar();
    if(!(SHARED && S.lineupsShared())){
      LIN={}; PLAN_GAME_MODE={}; CAR_GAME_SCHED={};
      saveLin(); savePlanGameMode(); saveCarGameSched();
    }
    renderList();
  }
};

/* =========================================================
   GETEILTE RESULTATE: PIN-DIALOG & STATUS
   ========================================================= */
function roNote(){
  return LANG==="en"
    ? "Results are entered by the coaches. With the coach PIN you can record results and plan lineups."
    : "Resultate tragen die Trainer ein. Mit dem Trainer-PIN kannst du selbst eintragen und Aufstellungen planen.";
}

function openPinDialog(onSuccess, atStart=false){
  const dlg = document.getElementById("pinDlg");
  const form = document.getElementById("pinForm");
  const input = document.getElementById("pinInput");
  const msg = document.getElementById("pinMsg");
  dlg.querySelector("h2").textContent = LANG==="en" ? "Coach mode" : "Trainer-Modus";
  document.getElementById("pinLbl").textContent = LANG==="en" ? "Coach PIN" : "Trainer-PIN";
  document.getElementById("pinHint").textContent = LANG==="en"
    ? "With the coach PIN you can plan lineups, use the timer and enter results. You get it from the tournament admin; it is stored on this device. Without PIN you can view the schedule, results and table."
    : "Mit dem Trainer-PIN planst du Aufstellungen, nutzt den Timer und trägst Resultate ein. Du erhältst ihn vom Turnier-Admin; er wird auf diesem Gerät gespeichert. Ohne PIN siehst du Spielplan, Resultate und Tabelle.";
  document.getElementById("pinOk").textContent = LANG==="en" ? "Unlock" : "Freischalten";
  document.getElementById("pinCancel").textContent = atStart ? (LANG==="en" ? "View only" : "Nur ansehen") : tr("cancel");
  input.value = ""; msg.textContent = "";
  form.onsubmit = async e=>{
    e.preventDefault();
    const ok = document.getElementById("pinOk");
    ok.disabled = true; msg.textContent = "";
    const res = await S.unlock(input.value);
    ok.disabled = false;
    if(res === "ok"){ dlg.close(); renderSyncBar(); if(onSuccess) onSuccess(); return; }
    msg.textContent = res === "wrong" ? (LANG==="en" ? "Wrong PIN." : "Falscher PIN.")
      : res === "locked" ? (LANG==="en" ? "Too many attempts. Please try again in 10 minutes." : "Zu viele Versuche. Bitte in 10 Minuten nochmals versuchen.")
      : (LANG==="en" ? "No connection. Please try again." : "Keine Verbindung. Bitte nochmals versuchen.");
    input.select();
  };
  document.getElementById("pinCancel").onclick = ()=>dlg.close();
  dlg.showModal();
  input.focus();
}

function renderSyncBar(){
  const bar = document.getElementById("syncBar");
  if(!bar || !SHARED) return;
  const n = S.pendingCount();
  let txt = "";
  if(n && !S.online()) txt = LANG==="en" ? `📴 Offline · ${n} change(s) will be sent later` : `📴 Offline · ${n} Änderung(en) werden später übertragen`;
  else if(n && !S.canEdit()) txt = LANG==="en" ? `🔒 ${n} change(s) not sent: PIN no longer valid` : `🔒 ${n} Änderung(en) nicht übertragen: PIN nicht mehr gültig`;
  else if(n) txt = LANG==="en" ? `⏳ Sending ${n} change(s) …` : `⏳ ${n} Änderung(en) werden übertragen …`;
  else if(!S.online()) txt = LANG==="en" ? "📴 Offline · results may not be up to date" : "📴 Offline · Resultate evtl. nicht aktuell";
  bar.textContent = txt;
  bar.hidden = !txt;
}

if(SHARED && S.initialLineups) applyRemoteLineups(S.initialLineups);
applyLang();
renderList();
setInterval(renderList, 30000);
if(SHARED){
  S.start(state=>{
    if(!applyRemote(state)) return;
    renderList();
    // Zuschauer: offenen Torzähler mit dem neuen Stand nachführen
    if(cnt.open && cg && !canEditRes()){
      const r = RES[cg.id];
      cur = r ? {a:r.a, b:r.b, pen:r.pen||null} : {a:0, b:0, pen:null};
      drawCounter();
    }
  }, ()=>{ renderSyncBar(); if(tab==="more") renderList(); }, state=>{
    if(!applyRemoteLineups(state)) return;
    renderList();
    // Offene Aufstellung (nicht im Bearbeiten-Modus) mit dem neuen Stand nachführen
    if(lineupDlg.open && !isEditingLineup && lg){ draftPlan = getGamePlan(lg.id); drawLineup(); }
  });
  renderSyncBar();
  // Beim Öffnen nach dem Trainer-PIN fragen; «Nur ansehen» wird pro Gerät gemerkt (später im Tab «Mehr» freischalten)
  const viewKey = P+"_view_only";
  let viewChosen = false;
  try { viewChosen = localStorage.getItem(viewKey) === "1"; } catch(e) {}
  if(viewOnly() && !viewChosen){
    const pinDlg = document.getElementById("pinDlg");
    const remember = ()=>{ if(viewOnly()) try { localStorage.setItem(viewKey, "1"); } catch(e) {} };
    pinDlg.addEventListener("close", remember, { once: true });
    openPinDialog(()=>renderList(), true);
  }
}
}
