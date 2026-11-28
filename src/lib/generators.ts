import { normalizeTime, parseTime } from './tournament';
import type { Group, GroupGame, KoGame } from './types';

export interface ScheduleOptions {
  /** Anspielzeit des ersten Spiels, «HH.MM» */
  start: string;
  /** Minuten von Anpfiff zu Anpfiff (Spielzeit + Wechselpause) */
  interval: number;
  /** Anzahl Felder, auf denen gleichzeitig gespielt wird */
  fields: number;
  /** Nummer des ersten Spiels */
  firstNr?: number;
}

export function addMinutes(time: string, minutes: number): string {
  const m = parseTime(time);
  if (Number.isNaN(m)) return time;
  const t = (m + minutes + 24 * 60) % (24 * 60);
  return normalizeTime(`${Math.floor(t / 60)}.${String(t % 60).padStart(2, '0')}`);
}

/**
 * Runden einer Gruppe nach dem Kreis-Verfahren (jeder gegen jeden).
 * Bei ungerader Teamzahl hat pro Runde ein Team spielfrei.
 */
export function roundRobinRounds(teams: string[]): [string, string][][] {
  const list = teams.length % 2 ? [...teams, ''] : [...teams];
  const n = list.length;
  const rounds: [string, string][][] = [];
  for (let r = 0; r < n - 1; r++) {
    const round: [string, string][] = [];
    for (let i = 0; i < n / 2; i++) {
      const a = list[i];
      const b = list[n - 1 - i];
      if (a && b) round.push(r % 2 === 0 ? [a, b] : [b, a]);
    }
    rounds.push(round);
    // Kreis drehen, erstes Team bleibt stehen
    list.splice(1, 0, list.pop()!);
  }
  return rounds;
}

/**
 * Gruppenspielplan: Runde für Runde, Gruppen abwechselnd; pro Zeitfenster
 * werden so viele Spiele angesetzt, wie Felder vorhanden sind.
 */
export function generateGroupGames(groups: Group[], opts: ScheduleOptions): GroupGame[] {
  const perGroup = groups.map((g) => roundRobinRounds(g.teams).flat().map(([a, b]) => ({ group: g.name, a, b })));
  // Reissverschluss über die Gruppen, damit sich Pausen gleichmässig verteilen
  const queue: { group: string; a: string; b: string }[] = [];
  const max = Math.max(0, ...perGroup.map((x) => x.length));
  for (let i = 0; i < max; i++) perGroup.forEach((list) => list[i] && queue.push(list[i]));

  const fields = Math.max(1, Math.floor(opts.fields));
  let nr = opts.firstNr ?? 1;
  return queue.map((g, i) => ({
    nr: nr++,
    time: addMinutes(opts.start, Math.floor(i / fields) * opts.interval),
    field: (i % fields) + 1,
    group: g.group,
    a: g.a,
    b: g.b,
  }));
}

/** Zeitfenster für eine Liste von Spielen (gleichzeitig auf mehreren Feldern) */
function slotTimes(count: number, opts: ScheduleOptions) {
  const fields = Math.max(1, Math.floor(opts.fields));
  return Array.from({ length: count }, (_, i) => ({
    time: addMinutes(opts.start, Math.floor(i / fields) * opts.interval),
    field: (i % fields) + 1,
  }));
}

/**
 * Platzierungsspiele zwischen zwei Gruppen: 1. A – 1. B um Rang 1, 2. A – 2. B um Rang 3 …
 * Reihenfolge wie üblich: tiefster Rang zuerst, Final am Schluss.
 */
export function generatePlacementGames(groupA: Group, groupB: Group, opts: ScheduleOptions): KoGame[] {
  const n = Math.min(groupA.teams.length, groupB.teams.length);
  const pos = Array.from({ length: n }, (_, i) => n - i); // n … 1
  const slots = slotTimes(n, opts);
  let nr = opts.firstNr ?? 1;
  return pos.map((p, i) => {
    const place = 2 * p - 1;
    return {
      nr: nr++,
      ...slots[i],
      label: place === 1 ? 'Final' : `Spiel um Rang ${place}`,
      labelEn: place === 1 ? 'Final' : `${place}${ordinalEn(place)} Place Match`,
      place,
      a: { type: 'group', group: groupA.name, pos: p },
      b: { type: 'group', group: groupB.name, pos: p },
    };
  });
}

/** Halbfinals (1. A – 2. B, 1. B – 2. A), danach Spiel um Rang 3 und Final */
export function generateSemifinals(groupA: Group, groupB: Group, opts: ScheduleOptions): KoGame[] {
  const nr = opts.firstNr ?? 1;
  const slots = slotTimes(4, { ...opts, fields: Math.min(opts.fields, 2) });
  return [
    { nr, ...slots[0], label: 'Halbfinal 1', labelEn: 'Semifinal 1', a: { type: 'group', group: groupA.name, pos: 1 }, b: { type: 'group', group: groupB.name, pos: 2 } },
    { nr: nr + 1, ...slots[1], label: 'Halbfinal 2', labelEn: 'Semifinal 2', a: { type: 'group', group: groupB.name, pos: 1 }, b: { type: 'group', group: groupA.name, pos: 2 } },
    { nr: nr + 2, ...slots[2], label: 'Spiel um Rang 3', labelEn: '3rd Place Match', place: 3, a: { type: 'loser', game: nr }, b: { type: 'loser', game: nr + 1 } },
    { nr: nr + 3, ...slots[3], label: 'Final', labelEn: 'Final', place: 1, a: { type: 'winner', game: nr }, b: { type: 'winner', game: nr + 1 } },
  ];
}

function ordinalEn(n: number): string {
  if (n % 100 >= 11 && n % 100 <= 13) return 'th';
  return ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th';
}
