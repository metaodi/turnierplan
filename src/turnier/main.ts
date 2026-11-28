import './app.css';
import { getTournament } from '../lib/supabase/tournaments';
import { toAppData } from '../lib/tournament';
import type { Tournament } from '../lib/types';
import { startApp } from './app.js';
import { createResultSync } from './sync';

function fail(msg: string) {
  const list = document.getElementById('list');
  if (!list) return;
  list.replaceChildren();
  const p = document.createElement('p');
  p.className = 'boot-msg';
  p.setAttribute('role', 'alert');
  p.textContent = msg;
  const a = document.createElement('a');
  a.href = './';
  a.textContent = '‹ Zur Übersicht';
  list.append(p, a);
}

async function boot() {
  const slug = new URLSearchParams(location.search).get('t');
  if (!slug) return fail('Kein Turnier angegeben.');
  // Letzter erfolgreich geladener Stand: damit die App auch ohne Empfang in der Halle startet
  const cacheKey = `turnierplan_cache_${slug}`;
  let t: Tournament | null;
  try {
    t = await getTournament(slug);
    try {
      if (t) localStorage.setItem(cacheKey, JSON.stringify(t));
      else localStorage.removeItem(cacheKey);
    } catch {
      /* Speicher voll/gesperrt */
    }
  } catch {
    try {
      t = JSON.parse(localStorage.getItem(cacheKey) || 'null') as Tournament | null;
    } catch {
      t = null;
    }
    if (!t) return fail('Das Turnier konnte nicht geladen werden. Bitte später nochmals versuchen.');
  }
  if (!t) return fail('Dieses Turnier gibt es nicht (oder es ist noch nicht veröffentlicht).');
  const sync = await createResultSync(t);
  startApp(toAppData(t), t, sync);
}

void boot();
