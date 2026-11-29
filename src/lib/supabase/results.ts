import { requireSupabase } from './client';

export interface ResultRow {
  key: string;
  value: unknown;
  updated_at: string;
}

/** Alle geteilten Resultate eines Turniers (inkl. Löscheinträge mit value = null) */
export async function fetchResults(tournamentId: string): Promise<ResultRow[]> {
  const { data, error } = await requireSupabase().from('tournament_results').select('key, value, updated_at').eq('tournament_id', tournamentId);
  if (error) throw new Error(error.message);
  return data as ResultRow[];
}

export class TooManyAttemptsError extends Error {}
/** RPC gibt es (noch) nicht: Migration nicht eingespielt */
export class MissingRpcError extends Error {}

function rpcError(message: string, code?: string): Error {
  if (code === 'PGRST202' || code === '42883') return new MissingRpcError(message);
  return message.includes('too_many_attempts') ? new TooManyAttemptsError(message) : new Error(message);
}

/** Prüft den Resultat-PIN (für Admins immer true) */
export async function checkResultPin(tournamentId: string, pin: string | null): Promise<boolean> {
  const { data, error } = await requireSupabase().rpc('check_result_pin', { p_tournament_id: tournamentId, p_pin: pin });
  if (error) throw rpcError(error.message);
  return data === true;
}

/** Braucht das Turnier einen PIN zum Eintragen? Ohne PIN darf jeder mit dem Link eintragen. */
export async function resultPinRequired(tournamentId: string): Promise<boolean> {
  const { data, error } = await requireSupabase().rpc('result_pin_required', { p_tournament_id: tournamentId });
  if (error) throw rpcError(error.message);
  return data !== false;
}

/** Schreibt ein Resultat (value null = löschen). false = PIN falsch. */
export async function setResult(tournamentId: string, pin: string | null, key: string, value: unknown): Promise<boolean> {
  const { data, error } = await requireSupabase().rpc('set_result', { p_tournament_id: tournamentId, p_pin: pin, p_key: key, p_value: value ?? null });
  if (error) throw rpcError(error.message);
  return data === true;
}

/** Geteilte Aufstellungen (nur Trainer-Modus). null = kein Zugriff (PIN falsch). */
export async function fetchLineups(tournamentId: string, pin: string | null): Promise<ResultRow[] | null> {
  const { data, error } = await requireSupabase().rpc('get_lineups', { p_tournament_id: tournamentId, p_pin: pin });
  if (error) throw rpcError(error.message, error.code);
  return data === null ? null : (data as ResultRow[]);
}

/** Aufstellung schreiben (value null = löschen). false = PIN falsch. */
export async function setLineup(tournamentId: string, pin: string | null, key: string, value: unknown): Promise<boolean> {
  const { data, error } = await requireSupabase().rpc('set_lineup', { p_tournament_id: tournamentId, p_pin: pin, p_key: key, p_value: value ?? null });
  if (error) throw rpcError(error.message, error.code);
  return data === true;
}

/** Admin: PIN setzen (leer = entfernen) */
export async function setResultPin(tournamentId: string, pin: string): Promise<void> {
  const { error } = await requireSupabase().rpc('set_result_pin', { p_tournament_id: tournamentId, p_pin: pin });
  if (error) throw new Error(error.message.includes('pin_length') ? 'Der PIN muss 4–32 Zeichen lang sein.' : error.message);
}

/** Admin: Ist ein PIN gesetzt? */
export async function hasResultPin(tournamentId: string): Promise<boolean> {
  const { data, error } = await requireSupabase().from('tournament_pins').select('tournament_id').eq('tournament_id', tournamentId).maybeSingle();
  if (error) throw new Error(error.message);
  return data !== null;
}

/** Admin: alle Resultate eines Turniers zurücksetzen (als Löscheinträge) */
export async function resetResults(tournamentId: string): Promise<void> {
  const { error } = await requireSupabase().from('tournament_results').update({ value: null, updated_at: new Date().toISOString() }).eq('tournament_id', tournamentId);
  if (error) throw new Error(error.message);
}
