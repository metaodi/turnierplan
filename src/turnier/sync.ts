/*
 * Geteilte Resultate: Abgleich zwischen der Turnier-App (localStorage) und Supabase.
 *
 * - Lesen: alle; die App fragt alle 15 s (nur solange sichtbar) den Stand ab.
 * - Schreiben: ohne gesetzten PIN alle mit dem Link, sonst nur mit Resultat-PIN des Turniers
 *   oder als angemeldeter Admin.
 * - Offline: Änderungen landen in einer Warteschlange (localStorage) und werden
 *   nachgeschickt, sobald wieder Verbindung besteht.
 */
import { currentUserId, isAdmin as isAdminUser } from '../lib/supabase/admin';
import { supabase } from '../lib/supabase/client';
import { checkResultPin, fetchResults, resultPinRequired, setResult, TooManyAttemptsError } from '../lib/supabase/results';
import type { Tournament } from '../lib/types';

export type UnlockResult = 'ok' | 'wrong' | 'locked' | 'offline';

export interface ResultSync {
  /** false ohne Supabase-Konfiguration: alles bleibt lokal wie bisher */
  enabled: boolean;
  canEdit(): boolean;
  isAdmin(): boolean;
  /** false: kein PIN gesetzt, jeder mit dem Link darf eintragen */
  pinRequired(): boolean;
  /** Anzahl noch nicht übertragener Änderungen */
  pendingCount(): number;
  /** false, wenn der letzte Abgleich fehlgeschlagen ist */
  online(): boolean;
  /** Stand beim Start (null = konnte nicht geladen werden) */
  initial: Map<string, unknown> | null;
  isPending(key: string): boolean;
  push(key: string, value: unknown): void;
  unlock(pin: string): Promise<UnlockResult>;
  lock(): void;
  /** onRemote: neuer Serverstand; onStatus: Freischaltung/Warteschlange/Verbindung geändert */
  start(onRemote: (state: Map<string, unknown>) => void, onStatus: () => void): void;
}

const POLL_MS = 15000;

function lsGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function lsSet(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* privater Modus o. ä. */
  }
}

export async function createResultSync(t: Tournament): Promise<ResultSync> {
  if (!supabase) {
    return {
      enabled: false,
      canEdit: () => true,
      isAdmin: () => false,
      pinRequired: () => false,
      pendingCount: () => 0,
      online: () => true,
      initial: null,
      isPending: () => false,
      push: () => {},
      unlock: async () => 'ok',
      lock: () => {},
      start: () => {},
    };
  }

  const pinKey = `${t.storage_prefix}_result_pin`;
  const queueKey = `${t.storage_prefix}_sync_pending`;
  const requiredKey = `${t.storage_prefix}_pin_required`;
  let pin = lsGet(pinKey);
  let admin = false;
  // Unbekannt (offline, Migration fehlt): wie bisher PIN verlangen
  let pinRequired = lsGet(requiredKey) !== '0';
  let isOnline = true;
  let onRemote: (state: Map<string, unknown>) => void = () => {};
  let onStatus: () => void = () => {};

  const queue = new Map<string, unknown>(Object.entries(JSON.parse(lsGet(queueKey) || '{}') as Record<string, unknown>));
  const saveQueue = () => lsSet(queueKey, queue.size ? JSON.stringify(Object.fromEntries(queue)) : null);

  try {
    const uid = await currentUserId();
    admin = uid ? await isAdminUser(uid) : false;
  } catch {
    admin = false;
  }

  async function refreshPinRequired(): Promise<void> {
    try {
      pinRequired = await resultPinRequired(t.id);
      lsSet(requiredKey, pinRequired ? null : '0');
    } catch {
      /* offline oder Migration fehlt: letzten Stand behalten */
    }
  }
  if (!admin) await refreshPinRequired();

  // Gespeicherten PIN prüfen (z. B. wenn der Admin ihn inzwischen geändert hat)
  if (pin && !admin && pinRequired) {
    try {
      if (!(await checkResultPin(t.id, pin))) {
        pin = null;
        lsSet(pinKey, null);
      }
    } catch {
      /* offline oder gesperrt: PIN vorerst behalten */
    }
  }

  const toMap = (rows: { key: string; value: unknown }[]) => new Map(rows.map((r) => [r.key, r.value]));
  let initial: Map<string, unknown> | null = null;
  try {
    initial = toMap(await fetchResults(t.id));
  } catch {
    isOnline = false;
  }

  const canEdit = () => admin || !pinRequired || !!pin;
  let flushing = false;

  async function flush(): Promise<void> {
    if (flushing || !queue.size || !canEdit()) return;
    flushing = true;
    try {
      for (const [key, value] of [...queue]) {
        const ok = await setResult(t.id, admin ? null : pin, key, value);
        if (!ok) {
          // PIN ungültig geworden bzw. inzwischen ein PIN gesetzt: sperren, Änderungen bleiben in der Warteschlange
          pin = null;
          lsSet(pinKey, null);
          if (!pinRequired) {
            pinRequired = true;
            lsSet(requiredKey, null);
          }
          break;
        }
        if (queue.get(key) === value) queue.delete(key);
      }
      isOnline = true;
    } catch (err) {
      if (err instanceof TooManyAttemptsError) {
        pin = null;
        lsSet(pinKey, null);
      } else isOnline = false;
    } finally {
      saveQueue();
      flushing = false;
      onStatus();
    }
  }

  async function poll(): Promise<void> {
    // Ohne Freischaltung nachschauen, ob der Admin den PIN inzwischen entfernt hat (bzw. gesetzt, siehe flush)
    if (!admin && !pin && pinRequired) await refreshPinRequired();
    await flush();
    try {
      const state = toMap(await fetchResults(t.id));
      isOnline = true;
      onRemote(state);
    } catch {
      isOnline = false;
    }
    onStatus();
  }

  return {
    enabled: true,
    canEdit,
    isAdmin: () => admin,
    pinRequired: () => pinRequired,
    pendingCount: () => queue.size,
    online: () => isOnline,
    initial,
    isPending: (key) => queue.has(key),
    push(key, value) {
      if (!canEdit()) return;
      queue.set(key, value ?? null);
      saveQueue();
      onStatus();
      void flush();
    },
    async unlock(candidate) {
      try {
        const ok = await checkResultPin(t.id, candidate.trim());
        if (!ok) return 'wrong';
      } catch (err) {
        return err instanceof TooManyAttemptsError ? 'locked' : 'offline';
      }
      pin = candidate.trim();
      lsSet(pinKey, pin);
      onStatus();
      void poll();
      return 'ok';
    },
    lock() {
      pin = null;
      lsSet(pinKey, null);
      onStatus();
    },
    start(remote, status) {
      onRemote = remote;
      onStatus = status;
      window.setInterval(() => {
        if (document.visibilityState === 'visible') void poll();
      }, POLL_MS);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') void poll();
      });
      window.addEventListener('online', () => void poll());
      void flush();
    },
  };
}
