import seed from '../../data/seed-tournaments.json';
import type { Tournament, TournamentSummary } from '../types';
import { supabase } from './client';

const SUMMARY_COLUMNS = 'id, slug, name, team, category, date, start_time, location, address, published';

/** Ohne Supabase-Konfiguration: die mitgelieferten Turniere (lokal entwickeln, Fallback) */
export const demoTournaments: Tournament[] = (seed as Omit<Tournament, 'id'>[]).map((t) => ({ ...t, id: t.slug }) as Tournament);

export const isDemo = !supabase;

/** Veröffentlichte Turniere (für Admins via RLS auch unveröffentlichte), nach Datum sortiert */
export async function listTournaments(): Promise<TournamentSummary[]> {
  if (!supabase) return demoTournaments.filter((t) => t.published);
  const { data, error } = await supabase
    .from('tournaments')
    .select(SUMMARY_COLUMNS)
    .eq('published', true)
    .order('date', { ascending: true })
    .order('start_time', { ascending: true });
  if (error) throw new Error(error.message);
  return data as TournamentSummary[];
}

/** Ein Turnier per Slug. Unveröffentlichte sieht nur ein angemeldeter Admin (RLS). */
export async function getTournament(slug: string): Promise<Tournament | null> {
  if (!supabase) return demoTournaments.find((t) => t.slug === slug) ?? null;
  const { data, error } = await supabase.from('tournaments').select('*').eq('slug', slug).maybeSingle();
  if (error) throw new Error(error.message);
  return (data as Tournament | null) ?? null;
}
