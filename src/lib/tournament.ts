import type { KoSlot, OutfieldPosition, Tournament, TournamentConfig } from './types';

/* ------------------------------------------------------------------------- */
/* Ableitungen für die Turnier-App                                            */
/* ------------------------------------------------------------------------- */

export interface AppSplit {
  id: string;
  label: string;
  mins: number[];
  ranges: string[];
  marks: number[];
}

export interface AppRolling {
  id: string;
  labelDe: string;
  labelEn: string;
  mins: number;
  marks: number[];
}

const fmtMin = (m: number) => {
  const whole = Math.floor(m);
  const sec = Math.round((m - whole) * 60);
  return `${whole}:${String(sec).padStart(2, '0')}`;
};

const fmtNum = (n: number) => String(n).replace(/\.0+$/, '');

/** [4,4,4] → {id:"4-4-4", label:"4 · 4 · 4 Min", ranges:["0:00–4:00",…], marks:[4,8]} */
export function toAppSplit(mins: number[]): AppSplit {
  let acc = 0;
  const ranges: string[] = [];
  const marks: number[] = [];
  mins.forEach((m, i) => {
    ranges.push(`${fmtMin(acc)}–${fmtMin(acc + m)}`);
    acc += m;
    if (i < mins.length - 1) marks.push(acc);
  });
  return { id: mins.map(fmtNum).join('-'), label: `${mins.map(fmtNum).join(' · ')} Min`, mins: [...mins], ranges, marks };
}

/** Rollwechsel alle `mins` Minuten: Alarm-Marken bis vor Spielende */
export function toAppRolling(mins: number, gameMinutes: number): AppRolling {
  const marks: number[] = [];
  for (let m = mins; m < gameMinutes - 1e-9; m += mins) marks.push(Math.round(m * 100) / 100);
  return { id: `${fmtNum(mins)}m`, labelDe: `Alle ${fmtNum(mins)} Min`, labelEn: `Every ${fmtNum(mins)}m`, mins, marks };
}

/** Sinnvolle Standard-Aufteilungen für eine Spielzeit (fürs Admin-Formular) */
export function defaultSplits(gameMinutes: number): number[][] {
  const g = gameMinutes;
  const out: number[][] = [];
  if (g % 2 === 0) out.push([g / 2, g / 2]);
  else out.push([Math.ceil(g / 2), Math.floor(g / 2)]);
  if (g % 3 === 0) out.push([g / 3, g / 3, g / 3]);
  else {
    const b = Math.floor(g / 3);
    out.push([b, g - 2 * b, b]);
  }
  if (g % 4 === 0 && g >= 8) out.push([g / 4, g / 4, g / 4, g / 4]);
  return out;
}

export const POSITION_LABELS: Record<OutfieldPosition | 'gk', { de: string; en: string; row: number }> = {
  lw: { de: 'Sturm L', en: 'Fwd L', row: 0 },
  cf: { de: 'Sturm M', en: 'Fwd C', row: 0 },
  rw: { de: 'Sturm R', en: 'Fwd R', row: 0 },
  ld: { de: 'Abwehr L', en: 'Def L', row: 1 },
  cd: { de: 'Abwehr M', en: 'Def C', row: 1 },
  rd: { de: 'Abwehr R', en: 'Def R', row: 1 },
  gk: { de: 'Torwart', en: 'Goalkeeper', row: 2 },
};

/** «HH.MM» oder «HH:MM» → Minuten seit Mitternacht, sonst NaN */
export function parseTime(t: string): number {
  const m = /^(\d{1,2})[.:](\d{2})$/.exec(t.trim());
  if (!m) return NaN;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return NaN;
  return h * 60 + min;
}

/** Normalisiert «9:05», «09.05» → «09.05» (Schreibweise im Spielplan) */
export function normalizeTime(t: string): string {
  const m = parseTime(t);
  if (Number.isNaN(m)) return t.trim();
  return `${String(Math.floor(m / 60)).padStart(2, '0')}.${String(m % 60).padStart(2, '0')}`;
}

/** Datenstrukturen im Format, das die Turnier-App erwartet */
export function toAppData(t: Tournament) {
  const c = t.config;
  const teamName = (code: string) => c.teams.find((x) => x.code === code)?.name ?? code;
  const ownGroup = c.groups.find((g) => g.teams.includes(c.ownTeam))?.name ?? c.groups[0]?.name ?? 'A';
  const slot = (s: KoSlot) => {
    if (s.type === 'group') return { type: 'grp', grp: s.group, pos: s.pos };
    const ref = c.knockout.find((k) => k.nr === s.game);
    const refDe = ref?.label ?? `Spiel ${s.game}`;
    const refEn = ref?.labelEn || ref?.label || `Match ${s.game}`;
    return {
      type: s.type,
      gid: `g${s.game}`,
      lblDe: `${s.type === 'winner' ? 'Sieger' : 'Verlierer'} ${refDe}`,
      lblEn: `${s.type === 'winner' ? 'Winner' : 'Loser'} ${refEn}`,
    };
  };
  const games = [...c.games]
    .sort((a, b) => a.nr - b.nr)
    .map((g) => ({ id: `g${g.nr}`, nr: g.nr, t: normalizeTime(g.time), f: g.field, grp: g.group, a: teamName(g.a), b: teamName(g.b) }));
  const ko = [...c.knockout]
    .sort((a, b) => a.nr - b.nr)
    .map((g) => ({
      id: `g${g.nr}`,
      nr: g.nr,
      t: normalizeTime(g.time),
      f: g.field,
      label: g.label,
      labelEn: g.labelEn || '',
      place: g.place ?? null,
      slotA: slot(g.a),
      slotB: slot(g.b),
    }));
  const all = [...games, ...ko];
  const times = [...new Set(all.map((g) => g.t))].sort((a, b) => parseTime(a) - parseTime(b));
  const positions = c.positions.length ? c.positions : (['lw', 'rw', 'ld', 'rd'] as OutfieldPosition[]);
  const slots = [...positions.map((id) => ({ id, label: POSITION_LABELS[id].de, row: POSITION_LABELS[id].row })), { id: 'gk', label: 'Torwart', row: 2, gk: true }];
  const splits = (c.splits.length ? c.splits : defaultSplits(c.gameMinutes)).map(toAppSplit);
  const rolling = (c.rollingIntervals.length ? c.rollingIntervals : [2, 3]).map((m) => toAppRolling(m, c.gameMinutes));
  const fields = Math.max(1, ...all.map((g) => g.f));
  return {
    team: t.team,
    teamShort: c.teamShort || t.team,
    squad: [...c.squad],
    slots,
    splits,
    rolling,
    teams: Object.fromEntries(c.teams.map((x) => [x.code, x.name])),
    groups: Object.fromEntries(c.groups.map((g) => [g.name, [...g.teams]])),
    ownGroup,
    games,
    ko,
    times,
    gameMs: c.gameMinutes * 60000,
    gameMinutes: c.gameMinutes,
    date: t.date,
    fields,
  };
}
export type AppData = ReturnType<typeof toAppData>;

/* ------------------------------------------------------------------------- */
/* Validierung (Admin)                                                        */
/* ------------------------------------------------------------------------- */

export function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

/** Nur absolute http(s)-Links (kein javascript: o. ä.) */
export function isHttpUrl(s: string): boolean {
  try {
    const u = new URL(s.trim());
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

export const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,79}$/;

/** Prüft ein Turnier und liefert verständliche Fehlermeldungen (leer = ok). */
export function validateTournament(t: Pick<Tournament, 'slug' | 'name' | 'team' | 'date' | 'storage_prefix' | 'config'>): string[] {
  const errs: string[] = [];
  const c: TournamentConfig = t.config;
  if (!t.name.trim()) errs.push('Turniername fehlt.');
  if (!t.team.trim()) errs.push('Teamname fehlt.');
  if (!SLUG_RE.test(t.slug)) errs.push('Kurzname für die URL (Slug): nur a–z, 0–9 und «-».');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t.date)) errs.push('Datum fehlt oder ist ungültig.');
  if (!/^[a-z0-9_]{1,40}$/.test(t.storage_prefix)) errs.push('Speicher-Präfix: nur a–z, 0–9 und «_».');
  if (c.officialUrl && !isHttpUrl(c.officialUrl)) errs.push('Offizieller Turnierlink: muss mit http:// oder https:// beginnen.');
  if (!(c.gameMinutes > 0 && c.gameMinutes <= 60)) errs.push('Spielzeit muss zwischen 1 und 60 Minuten liegen.');
  if (c.squad.length === 0) errs.push('Kader ist leer.');
  if (new Set(c.squad).size !== c.squad.length) errs.push('Kader enthält doppelte Namen.');
  if (c.positions.length === 0) errs.push('Mindestens eine Feldposition wählen.');
  c.splits.forEach((sp, i) => {
    const sum = sp.reduce((a, b) => a + b, 0);
    if (sp.some((m) => !(m > 0))) errs.push(`Blockaufteilung ${i + 1}: nur positive Minuten.`);
    else if (Math.abs(sum - c.gameMinutes) > 1e-9) errs.push(`Blockaufteilung ${sp.join('/')} ergibt ${sum} statt ${c.gameMinutes} Minuten.`);
  });
  c.rollingIntervals.forEach((m) => {
    if (!(m > 0 && m < c.gameMinutes)) errs.push(`Rollwechsel-Intervall ${m} Min. ist ungültig.`);
  });

  const codes = new Set<string>();
  c.teams.forEach((tm) => {
    if (!tm.code.trim()) errs.push(`Team «${tm.name}»: Kürzel fehlt.`);
    if (!tm.name.trim()) errs.push(`Team ${tm.code}: Name fehlt.`);
    if (codes.has(tm.code)) errs.push(`Team-Kürzel ${tm.code} ist doppelt.`);
    codes.add(tm.code);
  });
  if (!codes.has(c.ownTeam)) errs.push('Eigenes Team ist nicht in der Teamliste.');

  const groupNames = new Set<string>();
  const inGroup = new Map<string, string>();
  c.groups.forEach((g) => {
    if (!g.name.trim()) errs.push('Eine Gruppe hat keinen Namen.');
    if (groupNames.has(g.name)) errs.push(`Gruppe ${g.name} ist doppelt.`);
    groupNames.add(g.name);
    g.teams.forEach((code) => {
      if (!codes.has(code)) errs.push(`Gruppe ${g.name}: unbekanntes Team ${code}.`);
      if (inGroup.has(code)) errs.push(`Team ${code} ist in mehreren Gruppen.`);
      inGroup.set(code, g.name);
    });
  });
  if (c.groups.length === 0) errs.push('Mindestens eine Gruppe erfassen.');
  if (codes.has(c.ownTeam) && !inGroup.has(c.ownTeam)) errs.push('Eigenes Team ist in keiner Gruppe.');

  const nrs = new Set<number>();
  const checkCommon = (g: { nr: number; time: string; field: number }, what: string) => {
    if (!Number.isInteger(g.nr) || g.nr < 1) errs.push(`${what}: ungültige Spielnummer.`);
    if (nrs.has(g.nr)) errs.push(`Spielnummer ${g.nr} ist doppelt.`);
    nrs.add(g.nr);
    if (Number.isNaN(parseTime(g.time))) errs.push(`${what}: Zeit «${g.time}» ungültig (HH.MM).`);
    if (!(g.field === 1 || g.field === 2 || g.field === 3 || g.field === 4)) errs.push(`${what}: Feld muss 1–4 sein.`);
  };
  c.games.forEach((g) => {
    const what = `Spiel ${g.nr}`;
    checkCommon(g, what);
    if (!groupNames.has(g.group)) errs.push(`${what}: unbekannte Gruppe ${g.group}.`);
    if (g.a === g.b) errs.push(`${what}: Team spielt gegen sich selbst.`);
    [g.a, g.b].forEach((code) => {
      if (!codes.has(code)) errs.push(`${what}: unbekanntes Team ${code}.`);
      else if (inGroup.get(code) !== g.group) errs.push(`${what}: Team ${code} ist nicht in Gruppe ${g.group}.`);
    });
  });
  const koNrs = new Set(c.knockout.map((k) => k.nr));
  const places = new Set<number>();
  c.knockout.forEach((g) => {
    const what = `K.o.-Spiel ${g.nr}`;
    checkCommon(g, what);
    if (!g.label.trim()) errs.push(`${what}: Bezeichnung fehlt.`);
    if (g.place != null) {
      if (!Number.isInteger(g.place) || g.place < 1) errs.push(`${what}: Rang ungültig.`);
      if (places.has(g.place)) errs.push(`${what}: Rang ${g.place} wird mehrfach vergeben.`);
      places.add(g.place);
    }
    [g.a, g.b].forEach((s) => {
      if (s.type === 'group') {
        const grp = c.groups.find((x) => x.name === s.group);
        if (!grp) errs.push(`${what}: unbekannte Gruppe ${s.group}.`);
        else if (!(s.pos >= 1 && s.pos <= grp.teams.length)) errs.push(`${what}: Gruppe ${s.group} hat keinen Rang ${s.pos}.`);
      } else if (!koNrs.has(s.game)) errs.push(`${what}: verweist auf unbekanntes K.o.-Spiel ${s.game}.`);
      else if (s.game === g.nr) errs.push(`${what}: verweist auf sich selbst.`);
    });
  });
  return errs;
}

/** Ein leeres, sofort gültig ausfüllbares Turnier */
export function emptyConfig(): TournamentConfig {
  return {
    teamShort: '',
    ownTeam: 'EIG',
    gameMinutes: 10,
    squad: [],
    positions: ['lw', 'rw', 'ld', 'rd'],
    splits: defaultSplits(10),
    rollingIntervals: [2, 3],
    teams: [{ code: 'EIG', name: '' }],
    groups: [{ name: 'A', teams: ['EIG'] }],
    games: [],
    knockout: [],
    hall: { fields: 1 },
    texts: { de: {}, en: {} },
  };
}

/** Kopf- und Konfigurationsfelder, die ein JSON-Update übernimmt */
const IMPORT_FIELDS = ['name', 'team', 'category', 'date', 'start_time', 'location', 'address'] as const;

/**
 * JSON-Update für ein bestehendes Turnier: übernimmt Kopfdaten und Konfiguration aus der Datei,
 * behält aber id, Slug, Speicher-Präfix und Status. So bleiben Link, lokale Daten auf den Handys,
 * PIN und geteilte Resultate erhalten.
 */
export function applyImport(existing: Tournament, data: Partial<Tournament>): Tournament {
  const out: Tournament = { ...existing, config: structuredClone(data.config ?? existing.config) };
  for (const k of IMPORT_FIELDS) if (data[k] !== undefined) (out as unknown as Record<string, unknown>)[k] = data[k];
  return out;
}

/** Spielnummern, die es im bestehenden Turnier gibt, in der Datei aber nicht mehr (Resultate hängen an `g<nr>`) */
export function droppedGameNumbers(existing: TournamentConfig, next: TournamentConfig): number[] {
  const nrs = (c: TournamentConfig) => [...(c.games ?? []), ...(c.knockout ?? [])].map((g) => g.nr);
  const keep = new Set(nrs(next));
  return nrs(existing).filter((n) => !keep.has(n)).sort((a, b) => a - b);
}
