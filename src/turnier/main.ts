import './app.css';
import { getTournament } from '../lib/supabase/tournaments';
import { toAppData } from '../lib/tournament';
import { startApp } from './app.js';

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
  let t;
  try {
    t = await getTournament(slug);
  } catch {
    return fail('Das Turnier konnte nicht geladen werden. Bitte später nochmals versuchen.');
  }
  if (!t) return fail('Dieses Turnier gibt es nicht (oder es ist noch nicht veröffentlicht).');
  startApp(toAppData(t), t);
}

void boot();
