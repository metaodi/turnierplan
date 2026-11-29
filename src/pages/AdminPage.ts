import { confirmDialog } from '../components/confirmDialog';
import { openDialog } from '../components/dialog';
import { showToast } from '../components/toast';
import { formatDate, h } from '../lib/dom';
import { generateGroupGames, generatePlacementGames, generateSemifinals } from '../lib/generators';
import {
  currentUserId,
  deleteTournament,
  fetchAllTournaments,
  isAdmin,
  saveTournament,
  setPublished,
  signIn,
  signOut,
  type TournamentInput,
} from '../lib/supabase/admin';
import { hasResultPin, resetResults, setResultPin } from '../lib/supabase/results';
import { supabase } from '../lib/supabase/client';
import { applyImport, defaultSplits, droppedGameNumbers, emptyConfig, normalizeTime, POSITION_LABELS, slugify, validateTournament } from '../lib/tournament';
import {
  OUTFIELD_POSITIONS,
  type KoGame,
  type KoSlot,
  type RuleItem,
  type Tournament,
  type TournamentConfig,
  type TournamentTexts,
} from '../lib/types';

/* ========================================================================= */
/* Einstieg: Login → Berechtigung → Liste                                     */
/* ========================================================================= */

export async function renderAdminPage(root: HTMLElement): Promise<void> {
  document.title = 'Turnierplan Admin';
  if (!document.querySelector('meta[name="robots"]')) {
    document.head.append(h('meta', { name: 'robots', content: 'noindex' }));
  }
  if (!supabase) {
    root.replaceChildren(page(h('p', {}, 'Supabase ist nicht konfiguriert (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY).')));
    return;
  }
  const userId = await currentUserId();
  if (!userId) return renderLogin(root);
  try {
    if (!(await isAdmin(userId))) return renderForbidden(root);
  } catch {
    root.replaceChildren(page(h('p', { role: 'alert' }, 'Die Berechtigung konnte nicht geprüft werden.')));
    return;
  }
  // Direktlink aus der Turnier-App: ?admin&edit=<slug> öffnet gleich den Editor
  const params = new URLSearchParams(location.search);
  const editSlug = params.get('edit');
  if (editSlug) {
    params.delete('edit');
    history.replaceState(null, '', `${location.pathname}?${params.toString().replace(/=(&|$)/g, '$1')}`);
    try {
      const all = await fetchAllTournaments();
      const t = all.find((x) => x.slug === editSlug);
      if (t) return renderEditor(root, all, t, null);
      showToast(`Turnier «${editSlug}» nicht gefunden.`);
    } catch {
      /* Liste zeigt den Fehler */
    }
  }
  await renderList(root);
}

function page(...children: Node[]): HTMLElement {
  return h('main', { class: 'page admin' }, h('h1', {}, 'Turnierplan Admin'), ...children);
}

function renderLogin(root: HTMLElement): void {
  const email = h('input', { id: 'login-email', type: 'email', required: true, autocomplete: 'username' });
  const password = h('input', { id: 'login-password', type: 'password', required: true, autocomplete: 'current-password' });
  const error = h('p', { class: 'form-error', role: 'alert' });
  const submit = h('button', { type: 'submit', class: 'btn' }, 'Anmelden');
  const form = h(
    'form',
    { class: 'login' },
    h('div', { class: 'field' }, h('label', { for: 'login-email' }, 'E-Mail'), email),
    h('div', { class: 'field' }, h('label', { for: 'login-password' }, 'Passwort'), password),
    error,
    submit,
  );
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    submit.disabled = true;
    error.textContent = '';
    try {
      await signIn(email.value, password.value);
      await renderAdminPage(root);
    } catch {
      error.textContent = 'Anmeldung fehlgeschlagen. Bitte E-Mail und Passwort prüfen.';
      submit.disabled = false;
    }
  });
  root.replaceChildren(page(form));
  email.focus();
}

function logoutButton(root: HTMLElement): HTMLButtonElement {
  const logout = h('button', { type: 'button', class: 'btn secondary' }, 'Abmelden');
  logout.addEventListener('click', async () => {
    await signOut();
    await renderAdminPage(root);
  });
  return logout;
}

function renderForbidden(root: HTMLElement): void {
  root.replaceChildren(page(h('p', { role: 'alert' }, 'Dieses Konto hat keine Admin-Berechtigung.'), logoutButton(root)));
}

/* ========================================================================= */
/* Liste                                                                      */
/* ========================================================================= */

const previewUrl = (slug: string) => `turnier.html?t=${encodeURIComponent(slug)}`;

async function renderList(root: HTMLElement): Promise<void> {
  let all: Tournament[];
  try {
    all = await fetchAllTournaments();
  } catch (err) {
    root.replaceChildren(page(h('p', { role: 'alert' }, `Die Turniere konnten nicht geladen werden: ${(err as Error).message}`), logoutButton(root)));
    return;
  }

  const newBtn = h('button', { type: 'button', class: 'btn' }, '+ Neues Turnier');
  newBtn.addEventListener('click', () => renderEditor(root, all, null, null));
  const importInput = h('input', { type: 'file', accept: 'application/json,.json', class: 'sr-only', id: 'import-file' });
  const importBtn = h('label', { for: 'import-file', class: 'btn secondary' }, 'JSON importieren');
  importInput.addEventListener('change', async () => {
    const file = importInput.files?.[0];
    if (!file) return;
    try {
      const data = await readImportFile(file);
      const match = all.find((t) => t.slug === data.slug);
      const choice = match
        ? await choiceDialog(
            'Turnier existiert bereits',
            `Es gibt schon ein Turnier mit dem Slug «${match.slug}» (${match.team} · ${match.name}). Soll die Datei dieses Turnier aktualisieren oder ein neues Turnier anlegen?`,
            [['update', 'Bestehendes aktualisieren'], ['new', 'Als neues Turnier']],
          )
        : 'new';
      if (choice === 'update' && match) await startUpdate(root, all, match, data);
      else if (choice === 'new') renderEditor(root, all, null, data as Tournament);
    } catch (err) {
      showToast(`Import fehlgeschlagen: ${(err as Error).message}`);
    }
    importInput.value = '';
  });

  const rows = all.map((t) => listRow(root, all, t));
  root.replaceChildren(
    page(
      h('div', { class: 'admin-toolbar' }, h('div', { class: 'actions' }, newBtn, importBtn, importInput), h('div', { class: 'actions' }, h('a', { class: 'btn secondary', href: './' }, 'Zur Übersicht'), logoutButton(root))),
      h('h2', {}, 'Turniere'),
      all.length
        ? h(
            'div',
            { class: 'table-wrap' },
            h(
              'table',
              {},
              h('thead', {}, h('tr', {}, ...['Datum', 'Team', 'Turnier', 'Status', 'Aktionen'].map((t) => h('th', { scope: 'col' }, t)))),
              h('tbody', {}, ...rows),
            ),
          )
        : h('p', {}, 'Noch keine Turniere. Lege eines an oder importiere die mitgelieferten Turniere mit supabase/seed.sql.'),
    ),
  );
}

function listRow(root: HTMLElement, all: Tournament[], t: Tournament): HTMLElement {
  const edit = h('button', { type: 'button', class: 'btn small' }, 'Bearbeiten');
  edit.addEventListener('click', () => renderEditor(root, all, t, null));
  const copy = h('button', { type: 'button', class: 'btn secondary small' }, 'Duplizieren');
  copy.setAttribute('aria-label', `${t.team} · ${t.name} duplizieren`);
  copy.addEventListener('click', () => renderEditor(root, all, null, t));
  const pub = h('button', { type: 'button', class: 'btn secondary small' }, t.published ? 'Zurückziehen' : 'Veröffentlichen');
  pub.addEventListener('click', async () => {
    pub.disabled = true;
    try {
      await setPublished(t.id, !t.published);
      showToast(t.published ? 'Turnier ist nicht mehr öffentlich.' : 'Turnier ist veröffentlicht.');
      await renderList(root);
    } catch (err) {
      showToast(`Ändern fehlgeschlagen: ${(err as Error).message}`);
      pub.disabled = false;
    }
  });
  const updInput = h('input', { type: 'file', accept: 'application/json,.json', class: 'sr-only', id: `update-file-${t.id}` });
  const upd = h('label', { for: updInput.id, class: 'btn secondary small', 'aria-label': `${t.team} · ${t.name} mit JSON-Datei aktualisieren` }, 'JSON-Update');
  updInput.addEventListener('change', async () => {
    const file = updInput.files?.[0];
    if (!file) return;
    try {
      await startUpdate(root, all, t, await readImportFile(file));
    } catch (err) {
      showToast(`Update fehlgeschlagen: ${(err as Error).message}`);
    }
    updInput.value = '';
  });
  const exp = h('button', { type: 'button', class: 'btn secondary small' }, 'JSON');
  exp.setAttribute('aria-label', `${t.team} · ${t.name} als JSON exportieren`);
  exp.addEventListener('click', () => downloadJson(t));
  const del = h('button', { type: 'button', class: 'btn danger small' }, 'Löschen');
  del.setAttribute('aria-label', `${t.team} · ${t.name} löschen`);
  del.addEventListener('click', async () => {
    if (!(await confirmDialog('Turnier löschen?', `«${t.team} · ${t.name}» wirklich löschen? Das lässt sich nicht rückgängig machen.`, 'Ja, löschen'))) return;
    try {
      await deleteTournament(t.id);
      showToast('Turnier gelöscht.');
      await renderList(root);
    } catch (err) {
      showToast(`Löschen fehlgeschlagen: ${(err as Error).message}`);
    }
  });
  return h(
    'tr',
    {},
    h('td', {}, formatDate(t.date), t.start_time ? h('span', { class: 'field-hint' }, ` ${t.start_time.slice(0, 5)}`) : null),
    h('td', {}, t.team),
    h('td', {}, h('a', { href: previewUrl(t.slug), target: '_blank', rel: 'noopener' }, t.name), t.category ? h('div', { class: 'field-hint' }, t.category) : null),
    h('td', {}, h('span', { class: t.published ? 'badge ok' : 'badge draft' }, t.published ? 'Veröffentlicht' : 'Entwurf')),
    h('td', {}, h('div', { class: 'actions' }, edit, copy, pub, upd, updInput, exp, del)),
  );
}

async function readImportFile(file: File): Promise<Partial<Tournament>> {
  const data = JSON.parse(await file.text()) as Partial<Tournament>;
  if (!data.config || typeof data.config !== 'object') throw new Error('Keine Turnier-Konfiguration gefunden.');
  return data;
}

/** JSON-Update bestätigen lassen und den Editor des bestehenden Turniers mit den Daten der Datei öffnen */
async function startUpdate(root: HTMLElement, all: Tournament[], t: Tournament, data: Partial<Tournament>): Promise<void> {
  const notes = [
    `Kopfdaten, Spielmodus, Kader, Teams, Spiele, Halle und Texte von «${t.team} · ${t.name}» werden durch die Datei ersetzt.`,
    'Slug, Speicher-Präfix, Status, Trainer-PIN und eingetragene Resultate bleiben. Wirksam wird das Update erst mit «Speichern».',
  ];
  if (data.slug && data.slug !== t.slug) notes.push(`Die Datei hat einen anderen Slug («${data.slug}»); er wird ignoriert.`);
  const dropped = droppedGameNumbers(t.config, data.config as TournamentConfig);
  if (dropped.length) notes.push(`Achtung: Spiel ${dropped.join(', ')} fehlt in der Datei. Resultate dazu werden nicht mehr angezeigt.`);
  if (!(await confirmDialog('Mit JSON aktualisieren?', notes.join(' '), 'Weiter zum Editor'))) return;
  renderEditor(root, all, t, data);
}

/** Dialog mit mehreren Antworten; löst mit dem gewählten Wert oder `null` (abgebrochen) auf. */
function choiceDialog<T extends string>(title: string, message: string, options: [T, string][]): Promise<T | null> {
  return new Promise((resolve) => {
    let result: T | null = null;
    const buttons = options.map(([value, label], i) => {
      const b = h('button', { type: 'button', class: i === 0 ? 'btn' : 'btn secondary' }, label);
      b.addEventListener('click', () => ((result = value), dialog.close()));
      return b;
    });
    const cancel = h('button', { type: 'button', class: 'btn secondary', autofocus: true }, 'Abbrechen');
    const dialog = openDialog(title, h('div', {}, h('p', {}, message), h('div', { class: 'actions' }, ...buttons, cancel)));
    cancel.addEventListener('click', () => dialog.close());
    dialog.el.addEventListener('close', () => resolve(result));
  });
}

function downloadJson(t: Tournament): void {
  const { id: _id, created_at: _c, updated_at: _u, ...rest } = t;
  const blob = new Blob([JSON.stringify(rest, null, 2)], { type: 'application/json' });
  const a = h('a', { href: URL.createObjectURL(blob), download: `${t.slug}.json` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/* ========================================================================= */
/* Editor                                                                     */
/* ========================================================================= */

interface TeamRow {
  code: string;
  name: string;
  group: string;
}

interface Draft extends TournamentInput {
  /** Bearbeitungsform der Teams (wird beim Speichern in teams/groups umgewandelt) */
  teamRows: TeamRow[];
}

function toDraft(t: Partial<Tournament> | null): Draft {
  const config: TournamentConfig = { ...emptyConfig(), ...(structuredClone(t?.config) ?? {}) };
  config.texts = { de: { ...(config.texts?.de ?? {}) }, en: { ...(config.texts?.en ?? {}) } };
  config.hall = { ...(config.hall ?? { fields: 1 }) };
  const groupOf = new Map<string, string>();
  config.groups.forEach((g) => g.teams.forEach((code) => groupOf.set(code, g.name)));
  // Reihenfolge: nach Gruppen und Setzreihenfolge
  const ordered = [
    ...config.groups.flatMap((g) => g.teams),
    ...config.teams.map((x) => x.code).filter((c) => !groupOf.has(c)),
  ];
  const teamRows = ordered.map((code) => ({ code, name: config.teams.find((x) => x.code === code)?.name ?? '', group: groupOf.get(code) ?? '' }));
  return {
    slug: t?.slug ?? '',
    name: t?.name ?? '',
    team: t?.team ?? '',
    category: t?.category ?? '',
    date: t?.date ?? '',
    start_time: t?.start_time ? t.start_time.slice(0, 5) : '',
    location: t?.location ?? '',
    address: t?.address ?? '',
    published: t?.published ?? false,
    storage_prefix: t?.storage_prefix ?? '',
    config,
    teamRows,
  };
}

/** Teams/Gruppen aus den Bearbeitungszeilen in die Konfiguration übernehmen */
function syncTeams(d: Draft): void {
  const rows = d.teamRows.map((r) => ({ code: r.code.trim(), name: r.name.trim(), group: r.group.trim() }));
  const groups: string[] = [];
  rows.forEach((r) => r.group && !groups.includes(r.group) && groups.push(r.group));
  groups.sort((a, b) => a.localeCompare(b));
  d.config.groups = groups.map((name) => ({ name, teams: rows.filter((r) => r.group === name).map((r) => r.code) }));
  // Name des eigenen Teams kommt immer aus «Team (voller Name)»
  d.config.teams = rows.map(({ code, name }) => ({ code, name: code === d.config.ownTeam ? d.team.trim() || name : name }));
}

function toInput(d: Draft): TournamentInput {
  syncTeams(d);
  const clean = (s: string | null) => (s && s.trim() ? s.trim() : null);
  const texts = (x: TournamentTexts | undefined): TournamentTexts => {
    const out: TournamentTexts = {};
    for (const [k, v] of Object.entries(x ?? {})) {
      if (k === 'rules') {
        const rules = (v as RuleItem[]).map((r) => ({ title: r.title.trim(), body: r.body.trim() })).filter((r) => r.title || r.body);
        if (rules.length) out.rules = rules;
      } else if (typeof v === 'string' && v.trim()) (out as Record<string, string>)[k] = v.trim();
    }
    return out;
  };
  const config: TournamentConfig = {
    ...d.config,
    teamShort: d.config.teamShort.trim(),
    officialUrl: d.config.officialUrl?.trim() || undefined,
    squad: d.config.squad.map((s) => s.trim()).filter(Boolean),
    games: [...d.config.games].map((g) => ({ ...g, time: normalizeTime(g.time) })).sort((a, b) => a.nr - b.nr),
    knockout: [...d.config.knockout].map((g) => ({ ...g, time: normalizeTime(g.time), label: g.label.trim(), labelEn: g.labelEn?.trim() || undefined })).sort((a, b) => a.nr - b.nr),
    texts: { de: texts(d.config.texts.de), en: texts(d.config.texts.en) },
  };
  return {
    slug: d.slug.trim(),
    name: d.name.trim(),
    team: d.team.trim(),
    category: clean(d.category),
    date: d.date,
    start_time: clean(d.start_time),
    location: clean(d.location),
    address: clean(d.address),
    published: d.published,
    storage_prefix: d.storage_prefix.trim(),
    config,
  };
}

const suggestSlug = (d: Draft) => slugify([d.date, d.name, d.config.teamShort || d.team].filter(Boolean).join(' '));
const suggestPrefix = (slug: string) => slug.replace(/-/g, '_').slice(0, 40).replace(/_+$/, '');

let fieldId = 0;
const nextId = () => `f${++fieldId}`;

/* ---------- kleine Formular-Bausteine ---------- */

function textField(label: string, value: string, onInput: (v: string) => void, opts: { hint?: string; type?: string; placeholder?: string; required?: boolean; multiline?: boolean } = {}) {
  const id = nextId();
  const input = opts.multiline
    ? h('textarea', { id, rows: 3, placeholder: opts.placeholder })
    : h('input', { id, type: opts.type ?? 'text', placeholder: opts.placeholder, required: opts.required });
  input.value = value;
  input.addEventListener('input', () => onInput(input.value));
  return { el: h('div', { class: 'field' }, h('label', { for: id }, label + (opts.required ? ' *' : '')), input, opts.hint ? h('p', { class: 'field-hint' }, opts.hint) : null), input };
}

function checkField(label: string, checked: boolean, onChange: (v: boolean) => void, hint?: string) {
  const id = nextId();
  const input = h('input', { id, type: 'checkbox' });
  input.checked = checked;
  input.addEventListener('change', () => onChange(input.checked));
  return h('div', { class: 'field checkbox' }, input, h('div', {}, h('label', { for: id }, label), hint ? h('p', { class: 'field-hint' }, hint) : null));
}

function cellInput(value: string | number, aria: string, onInput: (v: string) => void, attrs: Record<string, string | number> = {}) {
  const input = h('input', { type: 'text', 'aria-label': aria, ...attrs });
  input.value = String(value ?? '');
  input.addEventListener('input', () => onInput(input.value));
  return input;
}

function cellSelect(options: [string, string][], value: string, aria: string, onChange: (v: string) => void) {
  const sel = h('select', { 'aria-label': aria }, ...options.map(([v, l]) => h('option', { value: v }, l)));
  if (!options.some(([v]) => v === value)) sel.append(h('option', { value }, value ? `${value} (?)` : '–'));
  sel.value = value;
  sel.addEventListener('change', () => onChange(sel.value));
  return sel;
}

function removeBtn(aria: string, onClick: () => void) {
  const b = h('button', { type: 'button', class: 'icon-btn', 'aria-label': aria, title: 'Entfernen' }, '✕');
  b.addEventListener('click', onClick);
  return b;
}

const num = (v: string) => (v.trim() === '' ? NaN : Number(v.replace(',', '.')));

/** Liste von Zahlenfolgen «5/5, 3/4/3» ↔ [[5,5],[3,4,3]] */
const splitsToText = (s: number[][]) => s.map((x) => x.join('/')).join(', ');
const textToSplits = (t: string) =>
  t
    .split(/[,;\n]+/)
    .map((x) => x.trim())
    .filter(Boolean)
    .map((x) => x.split(/[/\s·-]+/).filter(Boolean).map(num));

/* ---------- Editor ---------- */

function renderEditor(root: HTMLElement, all: Tournament[], existing: Tournament | null, template: Partial<Tournament> | null): void {
  const isNew = !existing;
  /** JSON-Update: bestehendes Turnier mit den Daten einer Datei */
  const isUpdate = !!existing && !!template;
  const d = toDraft(existing && template ? applyImport(existing, template) : existing ?? template);
  if (isNew) {
    // Kopie/Import: neues Datum erzwingen, Speicherplatz nicht mit dem Original teilen
    d.published = false;
    if (template) {
      d.slug = '';
      d.storage_prefix = '';
      if (all.some((t) => t.slug === template.slug)) d.date = '';
    }
  }
  let slugTouched = !isNew && !!d.slug;
  let prefixTouched = !isNew && !!d.storage_prefix;

  const sections = new Map<string, { el: HTMLElement; build: () => Node[] }>();
  function mount(key: string, build: () => Node[]): HTMLElement {
    const el = h('div', { class: 'section-body' });
    sections.set(key, { el, build });
    el.replaceChildren(...build());
    return el;
  }
  function refresh(...keys: string[]) {
    keys.forEach((k) => {
      const s = sections.get(k);
      if (s) s.el.replaceChildren(...s.build());
    });
  }

  /* --- 1. Allgemein --- */
  const slugField = textField('Kurzname für die URL (Slug)', d.slug, (v) => {
    d.slug = v;
    slugTouched = true;
    autoPrefix();
  }, { hint: 'Erscheint in der Adresse: turnier.html?t=… Nur a–z, 0–9 und «-».', required: true });
  const prefixField = textField('Speicher-Präfix', d.storage_prefix, (v) => {
    d.storage_prefix = v;
    prefixTouched = true;
  }, { hint: 'Name, unter dem Resultate und Aufstellungen auf den Handys gespeichert werden. Pro Turnier eindeutig; nach dem Turnier nicht mehr ändern, sonst sind erfasste Daten weg.', required: true });
  function autoSlug() {
    if (slugTouched) return;
    d.slug = suggestSlug(d);
    slugField.input.value = d.slug;
    autoPrefix();
  }
  function autoPrefix() {
    if (prefixTouched) return;
    d.storage_prefix = suggestPrefix(d.slug);
    prefixField.input.value = d.storage_prefix;
  }
  if (isNew) autoSlug();

  const general = h(
    'div',
    { class: 'grid-2' },
    textField('Turniername', d.name, (v) => ((d.name = v), autoSlug()), { required: true, placeholder: 'z. B. Philippe Beuchat Cup' }).el,
    textField('Datum', d.date, (v) => ((d.date = v), autoSlug()), { type: 'date', required: true }).el,
    textField('Team (voller Name)', d.team, (v) => ((d.team = v), autoSlug()), { required: true, placeholder: 'z. B. FC Thalwil Tigers' }).el,
    textField('Team-Kurzname', d.config.teamShort, (v) => ((d.config.teamShort = v), autoSlug()), { placeholder: 'z. B. Tigers', hint: 'Für Navigation und Anzeigen in der App.' }).el,
    textField('Kategorie', d.category ?? '', (v) => (d.category = v), { placeholder: 'z. B. Junioren F' }).el,
    textField('Erstes Spiel (Uhrzeit)', d.start_time ?? '', (v) => (d.start_time = v), { type: 'time' }).el,
    textField('Ort', d.location ?? '', (v) => (d.location = v), { placeholder: 'z. B. Turnhalle Gramatt' }).el,
    textField('Adresse', d.address ?? '', (v) => (d.address = v), { placeholder: 'Strasse, PLZ Ort', hint: 'Für den Google-Maps-Link auf der Übersicht.' }).el,
    textField('Offizieller Turnierlink', d.config.officialUrl ?? '', (v) => (d.config.officialUrl = v), {
      type: 'url',
      placeholder: 'https://www.turnieragenda.ch/de/event/schedule/…',
      hint: 'Spielplan/Resultate des Veranstalters. Erscheint in der App oben neben «Alle Turniere».',
    }).el,
    slugField.el,
    prefixField.el,
  );
  const publishedField = checkField('Veröffentlicht', d.published, (v) => (d.published = v), 'Nur veröffentlichte Turniere erscheinen auf der Übersicht und sind ohne Login abrufbar.');

  /* --- Resultate: PIN --- */
  let newPin = '';
  const pinStatus = h('p', { class: 'field-hint', role: 'status' }, existing ? 'Prüfe, ob ein PIN gesetzt ist …' : 'Noch kein PIN gesetzt: Alle mit dem Link haben den Trainer-Modus (Aufstellungen, Timer, Resultate).');
  const pinField = textField('Neuer Trainer-PIN', '', (v) => (newPin = v.trim()), {
    hint: 'Optional, mindestens 4 Zeichen. Die App fragt beim Öffnen danach: Mit PIN gibt es den Trainer-Modus (Aufstellungen, Timer, Resultate für alle eintragen), ohne PIN nur die Ansicht. Ist kein PIN gesetzt, haben alle mit dem Link den Trainer-Modus. Leer lassen = unverändert.',
  });
  pinField.input.setAttribute('autocomplete', 'off');
  pinField.input.setAttribute('inputmode', 'numeric');
  const removePin = h('button', { type: 'button', class: 'btn secondary small', hidden: true }, 'PIN entfernen');
  const resetBtn = h('button', { type: 'button', class: 'btn danger small', hidden: !existing }, 'Alle Resultate zurücksetzen');
  const showPinState = (set: boolean) => {
    pinStatus.textContent = set
      ? 'Ein PIN ist gesetzt. Trainer mit PIN haben den Trainer-Modus; alle anderen sehen Spielplan, Resultate und Tabelle nur an.'
      : 'Kein PIN gesetzt: Alle mit dem Link haben den Trainer-Modus und können Resultate eintragen und ändern (sobald das Turnier veröffentlicht ist).';
    removePin.hidden = !set;
  };
  if (existing) {
    hasResultPin(existing.id).then(showPinState, () => (pinStatus.textContent = 'PIN-Status konnte nicht geladen werden (Migration für Resultate eingespielt?).'));
    removePin.addEventListener('click', async () => {
      if (!(await confirmDialog('PIN entfernen?', 'Danach haben alle mit dem Link den Trainer-Modus und können Resultate eintragen und ändern.', 'PIN entfernen'))) return;
      try {
        await setResultPin(existing.id, '');
        showPinState(false);
        showToast('PIN entfernt.');
      } catch (err) {
        showToast(`Fehlgeschlagen: ${(err as Error).message}`);
      }
    });
    resetBtn.addEventListener('click', async () => {
      if (!(await confirmDialog('Alle Resultate zurücksetzen?', `Alle eingetragenen Resultate und Penalty-Entscheide von «${existing.team} · ${existing.name}» werden für alle gelöscht.`, 'Ja, zurücksetzen'))) return;
      try {
        await resetResults(existing.id);
        showToast('Resultate zurückgesetzt.');
      } catch (err) {
        showToast(`Fehlgeschlagen: ${(err as Error).message}`);
      }
    });
  }
  const pinBox = h('div', {}, pinStatus, pinField.el, h('div', { class: 'actions' }, removePin, resetBtn));

  /* --- 2. Spielmodus --- */
  const modeBody = mount('mode', () => {
    const splitsField = textField('Blockaufteilungen', splitsToText(d.config.splits), (v) => (d.config.splits = textToSplits(v)), {
      hint: 'Mögliche Aufteilungen der Spielzeit in Wechselblöcke, z. B. «5/5, 3/4/3». Jede Aufteilung muss die Spielzeit ergeben.',
    });
    const suggest = h('button', { type: 'button', class: 'btn secondary small' }, 'Vorschlag für Spielzeit übernehmen');
    suggest.addEventListener('click', () => {
      d.config.splits = defaultSplits(d.config.gameMinutes);
      refresh('mode');
    });
    const positions = h(
      'fieldset',
      { class: 'positions' },
      h('legend', {}, `Feldpositionen (${d.config.positions.length} + Torwart)`),
      ...OUTFIELD_POSITIONS.map((pos) =>
        checkField(POSITION_LABELS[pos].de, d.config.positions.includes(pos), (on) => {
          d.config.positions = OUTFIELD_POSITIONS.filter((p) => (p === pos ? on : d.config.positions.includes(p)));
          refresh('mode');
        }),
      ),
    );
    return [
      h(
        'div',
        { class: 'grid-2' },
        textField('Spielzeit (Minuten)', String(d.config.gameMinutes), (v) => (d.config.gameMinutes = num(v)), { type: 'number', required: true }).el,
        textField('Rollwechsel-Intervalle (Minuten)', d.config.rollingIntervals.join(', '), (v) => (d.config.rollingIntervals = v.split(/[,;\s]+/).filter(Boolean).map(num)), {
          hint: 'Für den Modus «fliegende Wechsel», z. B. «2, 2.5, 3».',
        }).el,
      ),
      splitsField.el,
      suggest,
      positions,
    ];
  });

  /* --- 3. Kader --- */
  const squad = textField('Spielerinnen und Spieler (eine Zeile pro Name)', d.config.squad.join('\n'), (v) => (d.config.squad = v.split('\n')), {
    multiline: true,
    hint: 'Vornamen genügen. Achtung: Die Namen sind für alle sichtbar, die den Turnier-Link kennen.',
  });
  (squad.input as HTMLTextAreaElement).rows = 8;

  /* --- 4. Teams & Gruppen --- */
  const teamsBody = mount('teams', () => {
    const rows = d.teamRows.map((r, i) => {
      const isOwn = r.code === d.config.ownTeam;
      const own = h('input', { type: 'radio', name: 'own-team', 'aria-label': `${r.name || r.code} ist das eigene Team` });
      own.checked = isOwn;
      own.addEventListener('change', () => {
        d.config.ownTeam = r.code;
        refresh('teams');
      });
      const name = isOwn ? h('span', { class: 'own-name' }, d.team || '(Team-Name oben)') : cellInput(r.name, `Name Team ${i + 1}`, (v) => (r.name = v), { class: 'wide' });
      const code = cellInput(r.code, `Kürzel Team ${i + 1}`, (v) => {
        const old = r.code;
        r.code = v.trim();
        renameTeamCode(d, old, r.code);
      }, { maxlength: 8, class: 'narrow' });
      code.addEventListener('change', () => refresh('teams', 'games', 'ko'));
      const group = cellInput(r.group, `Gruppe Team ${i + 1}`, (v) => (r.group = v.trim()), { maxlength: 12, class: 'narrow' });
      group.addEventListener('change', () => (syncTeams(d), refresh('games', 'ko')));
      return h(
        'tr',
        {},
        h('td', {}, own),
        h('td', {}, code),
        h('td', {}, name),
        h('td', {}, group),
        h(
          'td',
          {},
          moveBtns(d.teamRows, i, () => (syncTeams(d), refresh('teams', 'ko'))),
          isOwn ? null : removeBtn(`Team ${r.name || r.code} entfernen`, () => {
            d.teamRows.splice(i, 1);
            syncTeams(d);
            refresh('teams', 'games', 'ko');
          }),
        ),
      );
    });
    const add = h('button', { type: 'button', class: 'btn secondary small' }, '+ Team');
    add.addEventListener('click', () => {
      const last = d.teamRows[d.teamRows.length - 1];
      d.teamRows.push({ code: `T${d.teamRows.length + 1}`, name: '', group: last?.group ?? 'A' });
      syncTeams(d);
      refresh('teams', 'games', 'ko');
    });
    return [
      h('p', { class: 'field-hint' }, 'Kürzel sind kurze Codes (z. B. «WO»), die im Spielplan verwendet werden. Die Reihenfolge innerhalb einer Gruppe gilt bei Gleichstand ohne weiteren Entscheid. Eigenes Team mit ◉ markieren.'),
      h('div', { class: 'table-wrap' }, h('table', { class: 'edit' }, h('thead', {}, h('tr', {}, ...['Eigenes', 'Kürzel', 'Name', 'Gruppe', ''].map((t) => h('th', { scope: 'col' }, t)))), h('tbody', {}, ...rows))),
      add,
    ];
  });

  /* --- 5. Gruppenspiele --- */
  const teamOptions = (group: string): [string, string][] => d.teamRows.filter((r) => !group || r.group === group).map((r) => [r.code, `${r.code} · ${r.code === d.config.ownTeam ? d.team || 'eigenes Team' : r.name}`]);
  const groupOptions = (): [string, string][] => d.config.groups.map((g) => [g.name, g.name]);

  const gamesBody = mount('games', () => {
    const rows = d.config.games.map((g, i) => {
      const grp = cellSelect(groupOptions(), g.group, `Gruppe Spiel ${g.nr}`, (v) => ((g.group = v), refresh('games')));
      return h(
        'tr',
        {},
        h('td', {}, cellInput(g.nr, 'Spielnummer', (v) => (g.nr = num(v)), { class: 'narrow', inputmode: 'numeric' })),
        h('td', {}, cellInput(g.time, `Zeit Spiel ${g.nr}`, (v) => (g.time = v), { class: 'narrow', placeholder: 'HH.MM' })),
        h('td', {}, cellInput(g.field, `Feld Spiel ${g.nr}`, (v) => (g.field = num(v)), { class: 'tiny', inputmode: 'numeric' })),
        h('td', {}, grp),
        h('td', {}, cellSelect(teamOptions(g.group), g.a, `Team A Spiel ${g.nr}`, (v) => (g.a = v))),
        h('td', {}, cellSelect(teamOptions(g.group), g.b, `Team B Spiel ${g.nr}`, (v) => (g.b = v))),
        h('td', {}, removeBtn(`Spiel ${g.nr} entfernen`, () => (d.config.games.splice(i, 1), refresh('games')))),
      );
    });
    const add = h('button', { type: 'button', class: 'btn secondary small' }, '+ Spiel');
    add.addEventListener('click', () => {
      const last = d.config.games[d.config.games.length - 1];
      const grp = last?.group ?? d.config.groups[0]?.name ?? 'A';
      d.config.games.push({ nr: nextNr(d), time: last?.time ?? '', field: last?.field ?? 1, group: grp, a: '', b: '' });
      refresh('games');
    });
    const gen = h('button', { type: 'button', class: 'btn secondary small' }, 'Spielplan generieren …');
    gen.addEventListener('click', () => openGroupGenerator(d, () => refresh('games')));
    return [
      h('p', { class: 'field-hint' }, 'Erstgenanntes Team = Team A. Die Zeit im Format HH.MM wie auf dem offiziellen Spielplan.'),
      d.config.games.length
        ? h('div', { class: 'table-wrap' }, h('table', { class: 'edit' }, h('thead', {}, h('tr', {}, ...['Nr', 'Zeit', 'Feld', 'Gruppe', 'Team A', 'Team B', ''].map((t) => h('th', { scope: 'col' }, t)))), h('tbody', {}, ...rows)))
        : h('p', {}, 'Noch keine Gruppenspiele.'),
      h('div', { class: 'actions' }, add, gen),
    ];
  });

  /* --- 6. K.o.-Spiele --- */
  const koBody = mount('ko', () => {
    const rows = d.config.knockout.map((g, i) =>
      h(
        'tr',
        {},
        h('td', {}, cellInput(g.nr, 'Spielnummer', (v) => (g.nr = num(v)), { class: 'narrow', inputmode: 'numeric' })),
        h('td', {}, cellInput(g.time, `Zeit Spiel ${g.nr}`, (v) => (g.time = v), { class: 'narrow', placeholder: 'HH.MM' })),
        h('td', {}, cellInput(g.field, `Feld Spiel ${g.nr}`, (v) => (g.field = num(v)), { class: 'tiny', inputmode: 'numeric' })),
        h(
          'td',
          {},
          cellInput(g.label, `Bezeichnung Spiel ${g.nr}`, (v) => (g.label = v), { placeholder: 'z. B. Halbfinal 1' }),
          cellInput(g.labelEn ?? '', `Englische Bezeichnung Spiel ${g.nr}`, (v) => (g.labelEn = v), { placeholder: 'English (optional)', class: 'sub' }),
        ),
        h('td', {}, slotEditor(d, g, 'a', () => refresh('ko'))),
        h('td', {}, slotEditor(d, g, 'b', () => refresh('ko'))),
        h(
          'td',
          {},
          cellInput(g.place ?? '', `Rang Spiel ${g.nr}`, (v) => {
            const n = num(v);
            g.place = Number.isNaN(n) ? undefined : n;
          }, { class: 'tiny', inputmode: 'numeric', title: 'Platzierungsspiel: Sieger erhält diesen Rang, Verlierer Rang + 1. Leer bei Halbfinals.' }),
        ),
        h('td', {}, removeBtn(`Spiel ${g.nr} entfernen`, () => (d.config.knockout.splice(i, 1), refresh('ko')))),
      ),
    );
    const add = h('button', { type: 'button', class: 'btn secondary small' }, '+ K.o.-Spiel');
    add.addEventListener('click', () => {
      const g1 = d.config.groups[0]?.name ?? 'A';
      d.config.knockout.push({ nr: nextNr(d), time: '', field: 1, label: '', a: { type: 'group', group: g1, pos: 1 }, b: { type: 'group', group: d.config.groups[1]?.name ?? g1, pos: 1 } });
      refresh('ko');
    });
    const gen = h('button', { type: 'button', class: 'btn secondary small' }, 'K.o.-Phase generieren …');
    gen.addEventListener('click', () => openKoGenerator(d, () => refresh('ko')));
    return [
      h('p', { class: 'field-hint' }, 'Teams kommen aus einem Gruppenrang («2. Gruppe A») oder als Sieger/Verlierer eines anderen K.o.-Spiels. «Rang» nur bei Platzierungsspielen (Final = 1, Spiel um Rang 3 = 3 …).'),
      d.config.knockout.length
        ? h('div', { class: 'table-wrap' }, h('table', { class: 'edit' }, h('thead', {}, h('tr', {}, ...['Nr', 'Zeit', 'Feld', 'Bezeichnung', 'Team A', 'Team B', 'Rang', ''].map((t) => h('th', { scope: 'col' }, t)))), h('tbody', {}, ...rows)))
        : h('p', {}, 'Noch keine K.o.-Spiele.'),
      h('div', { class: 'actions' }, add, gen),
    ];
  });

  /* --- 7. Hallenplan --- */
  const hall = h(
    'div',
    {},
    h(
      'div',
      { class: 'field inline' },
      h('label', { for: 'hall-fields' }, 'Felder im Hallenplan'),
      cellSelect([['1', '1 Feld'], ['2', '2 Felder nebeneinander']], String(d.config.hall.fields), 'Felder im Hallenplan', (v) => (d.config.hall.fields = v === '2' ? 2 : 1)),
    ),
    checkField('Gelbe Strafraumlinie einzeichnen', !!d.config.hall.penaltyBox, (v) => (d.config.hall.penaltyBox = v)),
    checkField('Markierung «Überzieher» neben dem Tor', !!d.config.hall.bibs, (v) => (d.config.hall.bibs = v)),
  );

  /* --- 8. Texte --- */
  const textsBody = h('div', { class: 'grid-2 texts' }, textsColumn(d.config.texts.de, 'Deutsch', false), textsColumn(d.config.texts.en ?? (d.config.texts.en = {}), 'English (optional)', true));

  /* --- Speichern --- */
  const errorBox = h('div', { class: 'form-error', role: 'alert' });
  const save = h('button', { type: 'button', class: 'btn' }, isNew ? 'Turnier anlegen' : 'Speichern');
  const cancel = h('button', { type: 'button', class: 'btn secondary' }, 'Zurück zur Liste');
  cancel.addEventListener('click', async () => {
    if (await confirmDialog('Editor verlassen?', 'Nicht gespeicherte Änderungen gehen verloren.', 'Verlassen')) await renderList(root);
  });
  const preview = existing ? h('a', { class: 'btn secondary', href: previewUrl(existing.slug), target: '_blank', rel: 'noopener' }, 'Vorschau ↗') : null;
  save.addEventListener('click', async () => {
    const input = toInput(d);
    const errs = validateTournament(input);
    if (errs.length) {
      errorBox.replaceChildren(h('p', {}, 'Bitte korrigieren:'), h('ul', {}, ...errs.map((e) => h('li', {}, e))));
      errorBox.scrollIntoView({ block: 'nearest' });
      return;
    }
    errorBox.replaceChildren();
    save.disabled = true;
    try {
      if (newPin && newPin.length < 4) throw new Error('Der PIN muss mindestens 4 Zeichen lang sein.');
      const saved = await saveTournament(input, existing?.id);
      if (newPin) await setResultPin(saved.id, newPin);
      showToast('Turnier gespeichert.');
      const fresh = await fetchAllTournaments().catch(() => all);
      renderEditor(root, fresh, saved, null);
    } catch (err) {
      errorBox.replaceChildren(h('p', {}, `Speichern fehlgeschlagen: ${(err as Error).message}`));
      save.disabled = false;
    }
  });

  const section = (id: string, title: string, ...body: Node[]) => h('section', { class: 'edit-section', id }, h('h2', {}, title), ...body);
  root.replaceChildren(
    page(
      h('p', { class: 'field-hint' }, isNew ? (template ? 'Kopie bzw. Import – Datum, Kader und Spielplan anpassen.' : 'Neues Turnier') : isUpdate ? `JSON-Update für ${existing.team} · ${existing.name} – Änderungen prüfen und speichern. Noch ist nichts gespeichert.` : `Bearbeiten: ${existing.team} · ${existing.name}`),
      h(
        'nav',
        { class: 'admin-nav', 'aria-label': 'Abschnitte' },
        ...[
          ['allgemein', 'Allgemein'],
          ['resultate', 'Resultate'],
          ['modus', 'Spielmodus'],
          ['kader', 'Kader'],
          ['teams', 'Teams'],
          ['spiele', 'Gruppenspiele'],
          ['ko', 'K.o.'],
          ['halle', 'Halle'],
          ['texte', 'Texte'],
        ].map(([id, l]) => h('a', { href: `#${id}` }, l)),
      ),
      section('allgemein', 'Allgemein', general, publishedField),
      section('resultate', 'Resultate', pinBox),
      section('modus', 'Spielmodus', modeBody),
      section('kader', 'Kader', squad.el),
      section('teams', 'Teams & Gruppen', teamsBody),
      section('spiele', 'Gruppenspiele', gamesBody),
      section('ko', 'K.o.- und Platzierungsspiele', koBody),
      section('halle', 'Hallenplan', hall),
      section('texte', 'Texte in der App', h('p', { class: 'field-hint' }, 'Leere Felder zeigen Standardtexte. Englisch fällt auf Deutsch zurück.'), textsBody),
      h('div', { class: 'save-bar' }, errorBox, h('div', { class: 'actions' }, save, preview, cancel)),
    ),
  );
  window.scrollTo(0, 0);
}

function nextNr(d: Draft): number {
  return Math.max(0, ...d.config.games.map((g) => g.nr), ...d.config.knockout.map((g) => g.nr)) + 1;
}

/** Kürzel umbenennen: Verweise in Spielen und eigenem Team mitziehen */
function renameTeamCode(d: Draft, oldCode: string, newCode: string): void {
  if (oldCode === newCode) return;
  if (d.config.ownTeam === oldCode) d.config.ownTeam = newCode;
  d.config.games.forEach((g) => {
    if (g.a === oldCode) g.a = newCode;
    if (g.b === oldCode) g.b = newCode;
  });
  syncTeams(d);
}

function moveBtns<T>(list: T[], i: number, after: () => void): HTMLElement {
  const up = h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Nach oben', title: 'Nach oben', disabled: i === 0 }, '↑');
  up.addEventListener('click', () => {
    [list[i - 1], list[i]] = [list[i], list[i - 1]];
    after();
  });
  return up;
}

function slotEditor(d: Draft, g: KoGame, side: 'a' | 'b', onChange: () => void): HTMLElement {
  const s: KoSlot = g[side];
  const label = `Team ${side.toUpperCase()} Spiel ${g.nr}`;
  const type = cellSelect(
    [
      ['group', 'Gruppenrang'],
      ['winner', 'Sieger'],
      ['loser', 'Verlierer'],
    ],
    s.type,
    `${label}: Herkunft`,
    (v) => {
      g[side] = v === 'group' ? { type: 'group', group: d.config.groups[0]?.name ?? 'A', pos: 1 } : { type: v as 'winner' | 'loser', game: d.config.knockout.find((k) => k.nr !== g.nr)?.nr ?? 0 };
      onChange();
    },
  );
  if (s.type === 'group') {
    const pos = cellInput(s.pos, `${label}: Rang`, (v) => (s.pos = num(v)), { class: 'tiny', inputmode: 'numeric' });
    const grp = cellSelect(d.config.groups.map((x) => [x.name, `Gruppe ${x.name}`]), s.group, `${label}: Gruppe`, (v) => (s.group = v));
    return h('div', { class: 'slot-edit' }, type, pos, h('span', {}, '.'), grp);
  }
  const games = d.config.knockout.filter((k) => k.nr !== g.nr).map((k): [string, string] => [String(k.nr), `Nr. ${k.nr} ${k.label}`]);
  const ref = cellSelect(games, String(s.game), `${label}: Spiel`, (v) => (s.game = Number(v)));
  return h('div', { class: 'slot-edit' }, type, ref);
}

/* ---------- Texte ---------- */

const TEXT_FIELDS: { key: Exclude<keyof TournamentTexts, 'rules'>; label: string; hint?: string; multiline?: boolean }[] = [
  { key: 'subHeader', label: 'Unterzeile im App-Kopf', hint: 'Leer = «Turnier · Datum · Ort»' },
  { key: 'hintHome', label: 'Hinweis, wenn eigenes Team erstgenannt', hint: 'z. B. «🟢 Heimfarben · Richtung Tribüne»' },
  { key: 'hintAway', label: 'Hinweis, wenn eigenes Team zweitgenannt', hint: 'z. B. «🦺 Überzieher · Richtung Wand»' },
  { key: 'dirHome', label: 'Spielrichtung, wenn erstgenannt', hint: 'z. B. «⬆️ Spielrichtung: Tribüne»' },
  { key: 'dirAway', label: 'Spielrichtung, wenn zweitgenannt' },
  { key: 'pauseFinal', label: 'Text vor dem ersten K.o.-Spiel', hint: 'z. B. «Pause 14.15 – 14.28 Uhr · Danach»' },
  { key: 'pauseAll', label: 'Trenner Gruppen-/K.o.-Phase in «Alle Spiele»' },
  { key: 'penTie', label: 'Hinweis bei Gleichstand in der Tabelle' },
  { key: 'mapTitle', label: 'Hallenplan: Titel' },
  { key: 'mapSub', label: 'Hallenplan: Untertitel' },
  { key: 'mapCaption', label: 'Hallenplan: Legende', multiline: true },
  { key: 'hallTop', label: 'Hallenplan: Beschriftung oben', hint: 'z. B. «Kletterwand»' },
  { key: 'hallBottom', label: 'Hallenplan: Beschriftung unten', hint: 'z. B. «Zuschauertribüne»' },
  { key: 'jury', label: 'Hallenplan: Turnierleitung/Jury' },
  { key: 'rulesTitle', label: 'Titel des Reglement-Spickzettels' },
];

function textsColumn(tx: TournamentTexts, title: string, isEn: boolean): HTMLElement {
  const rulesBox = h('div', {});
  const drawRules = () => {
    tx.rules = tx.rules ?? [];
    const items = tx.rules.map((r, i) =>
      h(
        'div',
        { class: 'rule-edit' },
        textField(`Regel ${i + 1}: Titel`, r.title, (v) => (r.title = v)).el,
        textField(`Regel ${i + 1}: Text`, r.body, (v) => (r.body = v), { multiline: true }).el,
        removeBtn(`Regel ${i + 1} entfernen`, () => (tx.rules!.splice(i, 1), drawRules())),
      ),
    );
    const add = h('button', { type: 'button', class: 'btn secondary small' }, '+ Regel');
    add.addEventListener('click', () => (tx.rules!.push({ title: '', body: '' }), drawRules()));
    rulesBox.replaceChildren(h('h3', {}, 'Reglement-Spickzettel'), ...items, add);
  };
  drawRules();
  return h(
    'fieldset',
    { lang: isEn ? 'en' : 'de' },
    h('legend', {}, title),
    ...TEXT_FIELDS.map((f) => textField(f.label, tx[f.key] ?? '', (v) => ((tx as Record<string, string>)[f.key] = v), { hint: isEn ? undefined : f.hint, multiline: f.multiline }).el),
    rulesBox,
  );
}

/* ---------- Generatoren ---------- */

function openGroupGenerator(d: Draft, done: () => void): void {
  syncTeams(d);
  const start = textField('Erstes Spiel (HH.MM)', normalizeTime(d.start_time || '13.00'), () => {}, { required: true });
  const interval = textField('Abstand zwischen Anpfiffen (Minuten)', String(d.config.gameMinutes + 3), () => {}, { type: 'number', hint: 'Spielzeit plus Wechselpause' });
  const fields = textField('Anzahl Felder', String(Math.max(1, d.config.groups.length > 1 && d.config.hall.fields === 2 ? 2 : 1)), () => {}, { type: 'number' });
  const go = h('button', { type: 'button', class: 'btn' }, 'Generieren');
  const dialog = openDialog(
    'Gruppenspielplan generieren',
    h('div', {}, h('p', {}, `Jeder gegen jeden in ${d.config.groups.length} Gruppe(n). Bestehende Gruppenspiele werden ersetzt; bitte danach mit dem offiziellen Spielplan abgleichen.`), start.el, interval.el, fields.el, go),
  );
  go.addEventListener('click', () => {
    d.config.games = generateGroupGames(d.config.groups, { start: start.input.value, interval: num(interval.input.value) || 10, fields: num(fields.input.value) || 1, firstNr: 1 });
    dialog.close();
    done();
  });
}

function openKoGenerator(d: Draft, done: () => void): void {
  syncTeams(d);
  if (d.config.groups.length < 2) {
    showToast('Die Generatoren brauchen zwei Gruppen.');
    return;
  }
  const lastGroup = [...d.config.games].sort((a, b) => b.nr - a.nr)[0];
  const kind = cellSelect(
    [
      ['placement', 'Platzierungsspiele (1. A – 1. B um Rang 1, 2. A – 2. B um Rang 3 …)'],
      ['semis', 'Halbfinals (1. A – 2. B, 1. B – 2. A), Spiel um Rang 3 und Final'],
    ],
    'placement',
    'Art der K.o.-Phase',
    () => {},
  );
  const start = textField('Erstes K.o.-Spiel (HH.MM)', '', () => {}, { required: true });
  const interval = textField('Abstand zwischen Anpfiffen (Minuten)', String(d.config.gameMinutes + 3), () => {}, { type: 'number' });
  const fields = textField('Anzahl Felder', String(d.config.hall.fields), () => {}, { type: 'number' });
  const go = h('button', { type: 'button', class: 'btn' }, 'Generieren');
  const dialog = openDialog(
    'K.o.-Phase generieren',
    h('div', {}, h('p', {}, 'Bestehende K.o.-Spiele werden ersetzt. Verwendet die ersten beiden Gruppen.'), h('div', { class: 'field' }, kind), start.el, interval.el, fields.el, go),
  );
  go.addEventListener('click', () => {
    const [A, B] = d.config.groups;
    const opts = { start: start.input.value || lastGroup?.time || '12.00', interval: num(interval.input.value) || 10, fields: num(fields.input.value) || 1, firstNr: (lastGroup?.nr ?? 0) + 1 };
    d.config.knockout = kind.value === 'semis' ? generateSemifinals(A, B, opts) : generatePlacementGames(A, B, opts);
    dialog.close();
    done();
  });
}
