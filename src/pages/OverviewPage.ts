import { site } from '../config';
import { formatDate, h, mapsUrl, todayIso } from '../lib/dom';
import { listTournaments } from '../lib/supabase/tournaments';
import type { TournamentSummary } from '../lib/types';

function card(t: TournamentSummary, today: string): HTMLElement {
  const isToday = t.date === today;
  const maps = mapsUrl(t.location, t.address);
  const place =
    t.location || t.address
      ? h(
          'a',
          { class: 'place', href: maps ?? undefined, target: '_blank', rel: 'noopener', title: 'In Google Maps öffnen' },
          h('span', { class: 'pin', 'aria-hidden': 'true' }, '📍'),
          t.location || t.address || '',
          t.location && t.address ? h('span', { class: 'addr' }, t.address) : null,
        )
      : null;
  return h(
    'article',
    { class: isToday ? 'card today' : 'card' },
    h(
      'div',
      { class: 'card-main' },
      h(
        'a',
        { class: 'team card-link', href: `turnier.html?t=${encodeURIComponent(t.slug)}` },
        t.team,
        isToday ? h('span', { class: 'badge' }, 'Heute') : null,
      ),
      h('span', { class: 'name' }, t.name),
      t.category ? h('span', { class: 'cat' }, t.category) : null,
    ),
    h(
      'div',
      { class: 'card-meta' },
      h('span', { class: 'date' }, formatDate(t.date) + (t.start_time ? ` · ${t.start_time.slice(0, 5)} Uhr` : '')),
      place,
    ),
    h('span', { class: 'chev', 'aria-hidden': 'true' }, '›'),
  );
}

export async function renderOverviewPage(root: HTMLElement): Promise<void> {
  document.title = site.title;
  const upcoming = h('div', { class: 'list' }, h('p', { class: 'empty', role: 'status' }, 'Turniere werden geladen …'));
  const pastList = h('div', { class: 'list' });
  const past = h('section', { class: 'past', hidden: true }, h('h2', {}, 'Vergangene Turniere'), pastList);
  root.replaceChildren(
    h(
      'div',
      { class: 'wrap' },
      h('header', {}, h('h1', {}, site.title), h('p', {}, site.subtitle)),
      h('section', {}, h('h2', {}, 'Kommende Turniere'), upcoming),
      past,
    ),
  );

  let list: TournamentSummary[];
  try {
    list = await listTournaments();
  } catch {
    upcoming.replaceChildren(h('p', { class: 'empty', role: 'alert' }, 'Die Turniere konnten nicht geladen werden. Bitte später nochmals versuchen.'));
    return;
  }
  const today = todayIso();
  const sorted = [...list].sort((a, b) => a.date.localeCompare(b.date) || (a.start_time ?? '').localeCompare(b.start_time ?? '') || a.team.localeCompare(b.team));
  const next = sorted.filter((t) => t.date >= today);
  const done = sorted.filter((t) => t.date < today).reverse();
  upcoming.replaceChildren(...(next.length ? next.map((t) => card(t, today)) : [h('p', { class: 'empty' }, 'Aktuell sind keine Turniere geplant.')]));
  if (done.length) {
    pastList.replaceChildren(...done.map((t) => card(t, today)));
    past.hidden = false;
  }
}
