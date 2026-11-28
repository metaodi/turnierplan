import type { Tournament } from '../types';
import { requireSupabase } from './client';

/** Meldet an. Wirft bei falschen Zugangsdaten. */
export async function signIn(email: string, password: string): Promise<void> {
  const { error } = await requireSupabase().auth.signInWithPassword({ email, password });
  if (error) throw new Error(error.message);
}

export async function signOut(): Promise<void> {
  await requireSupabase().auth.signOut();
}

/** Die angemeldete Nutzer-ID, oder `null`. */
export async function currentUserId(): Promise<string | null> {
  const { data } = await requireSupabase().auth.getSession();
  return data.session?.user.id ?? null;
}

/** Berechtigung kommt aus der Tabelle `turnier_admins` (RLS: man sieht nur die eigene Zeile). */
export async function isAdmin(userId: string): Promise<boolean> {
  const { data, error } = await requireSupabase().from('turnier_admins').select('user_id').eq('user_id', userId).maybeSingle();
  if (error) throw new Error(error.message);
  return data !== null;
}

/** Alle Turniere inkl. Entwürfe (nur mit Admin-Rechten, sonst nur veröffentlichte). */
export async function fetchAllTournaments(): Promise<Tournament[]> {
  const { data, error } = await requireSupabase().from('tournaments').select('*').order('date', { ascending: false });
  if (error) throw new Error(error.message);
  return data as Tournament[];
}

export type TournamentInput = Omit<Tournament, 'id' | 'created_at' | 'updated_at'>;

function friendly(message: string): string {
  if (message.includes('tournaments_slug_key')) return 'Dieser Kurzname (Slug) ist schon vergeben.';
  if (message.includes('tournaments_storage_prefix_key')) return 'Dieser Speicher-Präfix ist schon vergeben.';
  return message;
}

/** Neu anlegen (ohne id) oder aktualisieren (mit id). Gibt das gespeicherte Turnier zurück. */
export async function saveTournament(input: TournamentInput, id?: string): Promise<Tournament> {
  const sb = requireSupabase();
  const query = id ? sb.from('tournaments').update(input).eq('id', id) : sb.from('tournaments').insert(input);
  const { data, error } = await query.select('*').single();
  if (error) throw new Error(friendly(error.message));
  return data as Tournament;
}

export async function setPublished(id: string, published: boolean): Promise<void> {
  const { error } = await requireSupabase().from('tournaments').update({ published }).eq('id', id);
  if (error) throw new Error(error.message);
}

export async function deleteTournament(id: string): Promise<void> {
  const { error } = await requireSupabase().from('tournaments').delete().eq('id', id);
  if (error) throw new Error(error.message);
}
