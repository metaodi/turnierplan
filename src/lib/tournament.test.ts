import { describe, expect, it } from 'vitest';
import seed from '../data/seed-tournaments.json';
import { addMinutes, generateGroupGames, generatePlacementGames, generateSemifinals, roundRobinRounds } from './generators';
import { applyImport, droppedGameNumbers, normalizeTime, slugify, toAppData, toAppRolling, toAppSplit, validateTournament } from './tournament';
import type { Tournament } from './types';

const tournaments = (seed as Omit<Tournament, 'id'>[]).map((t) => ({ ...t, id: t.slug }) as Tournament);

describe('Seed-Turniere', () => {
  it.each(tournaments.map((t) => [t.slug, t] as const))('%s ist gültig', (_slug, t) => {
    expect(validateTournament(t)).toEqual([]);
  });

  it('Pumas: Halbfinal-Slots verweisen auf Gruppenränge, Finals auf Sieger/Verlierer', () => {
    const d = toAppData(tournaments.find((t) => t.slug.endsWith('pumas'))!);
    expect(d.ownGroup).toBe('A');
    expect(d.slots.map((s) => s.id)).toEqual(['lw', 'cf', 'rw', 'ld', 'cd', 'rd', 'gk']);
    expect(d.ko.find((g) => g.nr === 20)!.slotA).toMatchObject({ type: 'winner', gid: 'g15' });
    expect(d.gameMs).toBe(12 * 60000);
  });

  it('Panthers spielen in Gruppe B', () => {
    expect(toAppData(tournaments.find((t) => t.slug.endsWith('panthers'))!).ownGroup).toBe('B');
  });
});

describe('Ableitungen', () => {
  it('Blockaufteilung', () => {
    expect(toAppSplit([3, 4, 3])).toEqual({ id: '3-4-3', label: '3 · 4 · 3 Min', mins: [3, 4, 3], ranges: ['0:00–3:00', '3:00–7:00', '7:00–10:00'], marks: [3, 7] });
  });
  it('Rollwechsel mit halben Minuten', () => {
    expect(toAppRolling(2.5, 10)).toMatchObject({ id: '2.5m', marks: [2.5, 5, 7.5] });
    expect(toAppRolling(2, 12).marks).toEqual([2, 4, 6, 8, 10]);
  });
  it('Zeiten und Slugs', () => {
    expect(normalizeTime('9:05')).toBe('09.05');
    expect(addMinutes('13.52', 13)).toBe('14.05');
    expect(slugify('2027-01-16 Thalwil Cup – Tigers Ä')).toBe('2027-01-16-thalwil-cup-tigers-ae');
  });
});

describe('Validierung', () => {
  it('erkennt typische Fehler', () => {
    const t = structuredClone(tournaments[0]);
    t.config.games[0].a = 'XX';
    t.config.splits.push([5, 4]);
    t.config.knockout[0].a = { type: 'winner', game: 99 };
    const errs = validateTournament(t);
    expect(errs).toContain('Spiel 1: unbekanntes Team XX.');
    expect(errs).toContain('Blockaufteilung 5/4 ergibt 9 statt 10 Minuten.');
    expect(errs).toContain('K.o.-Spiel 13: verweist auf unbekanntes K.o.-Spiel 99.');
  });

  it('offizieller Turnierlink: nur http(s)', () => {
    const t = structuredClone(tournaments[0]);
    t.config.officialUrl = 'https://www.turnieragenda.ch/de/event/schedule/42209';
    expect(validateTournament(t)).toEqual([]);
    t.config.officialUrl = 'javascript:alert(1)';
    expect(validateTournament(t)).toContain('Offizieller Turnierlink: muss mit http:// oder https:// beginnen.');
  });
});

describe('Generatoren', () => {
  it('Jeder gegen jeden: alle Paarungen genau einmal', () => {
    const rounds = roundRobinRounds(['A', 'B', 'C', 'D']);
    expect(rounds).toHaveLength(3);
    const pairs = rounds.flat().map((p) => [...p].sort().join('-'));
    expect(new Set(pairs).size).toBe(6);
    expect(roundRobinRounds(['A', 'B', 'C']).flat()).toHaveLength(3);
  });

  it('Gruppenspielplan auf 2 Feldern', () => {
    const games = generateGroupGames(
      [
        { name: 'A', teams: ['a1', 'a2', 'a3', 'a4'] },
        { name: 'B', teams: ['b1', 'b2', 'b3', 'b4'] },
      ],
      { start: '13.00', interval: 13, fields: 2 },
    );
    expect(games).toHaveLength(12);
    expect(games.slice(0, 2).map((g) => [g.time, g.field, g.group])).toEqual([
      ['13.00', 1, 'A'],
      ['13.00', 2, 'B'],
    ]);
    expect(games[11]).toMatchObject({ nr: 12, time: '14.05', field: 2 });
  });

  it('Platzierungsspiele und Halbfinals', () => {
    const A = { name: 'A', teams: ['1', '2', '3', '4'] };
    const B = { name: 'B', teams: ['5', '6', '7', '8'] };
    const pl = generatePlacementGames(A, B, { start: '14.28', interval: 13, fields: 2, firstNr: 13 });
    expect(pl.map((g) => [g.nr, g.time, g.field, g.place])).toEqual([
      [13, '14.28', 1, 7],
      [14, '14.28', 2, 5],
      [15, '14.41', 1, 3],
      [16, '14.41', 2, 1],
    ]);
    const sf = generateSemifinals(A, B, { start: '16.00', interval: 14, fields: 1, firstNr: 13 });
    expect(sf[3]).toMatchObject({ label: 'Final', place: 1, a: { type: 'winner', game: 13 } });
  });
});

describe('JSON-Update', () => {
  const base = tournaments[0];
  it('übernimmt Kopf und Konfiguration, behält id, Slug, Präfix und Status', () => {
    const data = { ...base, id: 'x', slug: 'anderer-slug', storage_prefix: 'anders', published: !base.published, name: 'Neu', config: { ...base.config, positions: ['lw', 'rw'] } } as Partial<Tournament>;
    const t = applyImport(base, data);
    expect(t).toMatchObject({ id: base.id, slug: base.slug, storage_prefix: base.storage_prefix, published: base.published, name: 'Neu' });
    expect(t.config.positions).toEqual(['lw', 'rw']);
    expect(t.config).not.toBe(data.config);
  });
  it('meldet wegfallende Spielnummern', () => {
    const next = { ...base.config, games: base.config.games.slice(1) };
    expect(droppedGameNumbers(base.config, next)).toEqual([base.config.games[0].nr]);
    expect(droppedGameNumbers(base.config, base.config)).toEqual([]);
  });
});
