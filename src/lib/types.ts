/**
 * Datenmodell eines Turniers.
 *
 * Ein Turnier ist immer aus Sicht eines eigenen Teams (z. B. «FC Thalwil Pumas»)
 * erfasst. In Supabase liegen die Kopfdaten als Spalten, alles andere als JSON
 * in `config` (siehe supabase/migrations).
 */

/** Positionen auf dem Spielfeld. Reihe 0 = Sturm, 1 = Abwehr, Torwart immer dabei. */
export const OUTFIELD_POSITIONS = ['lw', 'cf', 'rw', 'ld', 'cd', 'rd'] as const;
export type OutfieldPosition = (typeof OUTFIELD_POSITIONS)[number];
export type Position = OutfieldPosition | 'gk';

export interface TeamRef {
  /** Kurzcode, eindeutig im Turnier (z. B. «WO»). Wird in Gruppen und Spielen referenziert. */
  code: string;
  name: string;
}

export interface Group {
  /** z. B. «A» */
  name: string;
  /** Team-Codes in Setzreihenfolge (bei Gleichstand ohne Entscheid) */
  teams: string[];
}

export interface GroupGame {
  nr: number;
  /** «HH.MM» wie im Original-Spielplan */
  time: string;
  field: number;
  group: string;
  a: string;
  b: string;
}

/** Herkunft eines Teams in einem K.o.-Spiel. */
export type KoSlot =
  | { type: 'group'; group: string; pos: number }
  | { type: 'winner' | 'loser'; game: number };

export interface KoGame {
  nr: number;
  time: string;
  field: number;
  /** z. B. «Halbfinal 1», «Spiel um Rang 3», «Final» */
  label: string;
  labelEn?: string;
  /** Platzierungsspiel: Sieger erhält diesen Rang, Verlierer Rang + 1 */
  place?: number;
  a: KoSlot;
  b: KoSlot;
}

export interface RuleItem {
  title: string;
  body: string;
}

/** Übersetzbare Turniertexte. Leere Felder fallen auf Deutsch bzw. die Standardtexte zurück. */
export interface TournamentTexts {
  /** Unterzeile im Kopf der App (leer = «Turnier · Datum · Ort») */
  subHeader?: string;
  rulesTitle?: string;
  rules?: RuleItem[];
  /** Hinweis, wenn das eigene Team erstgenannt ist (Anstoss/Heimfarben) */
  hintHome?: string;
  /** Hinweis, wenn das eigene Team zweitgenannt ist (z. B. Überzieher) */
  hintAway?: string;
  /** Spielrichtung, wenn erstgenannt */
  dirHome?: string;
  /** Spielrichtung, wenn zweitgenannt */
  dirAway?: string;
  mapTitle?: string;
  mapSub?: string;
  mapCaption?: string;
  /** Beschriftung oben im Hallenplan (z. B. «Kletterwand») */
  hallTop?: string;
  /** Beschriftung unten im Hallenplan (z. B. «Zuschauertribüne») */
  hallBottom?: string;
  /** Beschriftung Turnierleitung/Jury */
  jury?: string;
  /** Hinweis bei Gleichstand in der Gruppe (Penaltyschiessen o. ä.) */
  penTie?: string;
  /** Text vor dem ersten K.o.-Spiel des eigenen Teams, z. B. «Pause 14.15 – 14.28 Uhr · Danach» */
  pauseFinal?: string;
  /** Trenner zwischen Gruppen- und K.o.-Phase in «Alle Spiele» */
  pauseAll?: string;
}

export interface HallConfig {
  /** Anzahl Felder im Hallenplan (1 oder 2) */
  fields: 1 | 2;
  /** Gelbe Strafraumlinie einzeichnen */
  penaltyBox?: boolean;
  /** Markierung «Überzieher» neben dem Tor */
  bibs?: boolean;
}

export interface TournamentConfig {
  /** Offizielle Turnierseite des Veranstalters (Spielplan, Resultate), http(s) */
  officialUrl?: string;
  /** Kurzname des eigenen Teams für Navigation und Anzeigen, z. B. «Pumas» */
  teamShort: string;
  /** Code des eigenen Teams in `teams` */
  ownTeam: string;
  /** Spielzeit pro Spiel in Minuten */
  gameMinutes: number;
  /** Kader (Vornamen) */
  squad: string[];
  /** Feldspieler-Positionen (Torwart ist immer dabei) */
  positions: OutfieldPosition[];
  /** Mögliche Blockaufteilungen der Spielzeit, z. B. [[6,6],[4,4,4]] */
  splits: number[][];
  /** Intervalle (Minuten) für Rollwechsel, z. B. [2,3,4] */
  rollingIntervals: number[];
  teams: TeamRef[];
  groups: Group[];
  games: GroupGame[];
  knockout: KoGame[];
  hall: HallConfig;
  texts: { de: TournamentTexts; en?: TournamentTexts };
}

export interface Tournament {
  id: string;
  slug: string;
  /** Name des Turniers, z. B. «Srey On Hallencup» */
  name: string;
  /** Voller Name des eigenen Teams, z. B. «FC Thalwil Pumas» */
  team: string;
  category: string | null;
  /** ISO-Datum JJJJ-MM-TT */
  date: string;
  /** «HH:MM» */
  start_time: string | null;
  location: string | null;
  address: string | null;
  published: boolean;
  /**
   * Präfix für den localStorage des Browsers. Pro Turnier eindeutig, damit sich
   * Resultate verschiedener Turniere nicht überschreiben.
   */
  storage_prefix: string;
  config: TournamentConfig;
  created_at?: string;
  updated_at?: string;
}

/** Was die Übersichtsseite braucht (ohne Konfiguration) */
export type TournamentSummary = Pick<
  Tournament,
  'id' | 'slug' | 'name' | 'team' | 'category' | 'date' | 'start_time' | 'location' | 'address' | 'published'
>;
