# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run dev          # Vite dev server, http://localhost:5173
npm run typecheck    # tsc --noEmit (also part of `npm run build`)
npm test             # vitest run
npm run build        # typecheck + production build into dist/ (VITE_BASE=/turnierplan/ for GitHub Pages)
npm run seed         # regenerate supabase/seed.sql from src/data/seed-tournaments.json
```

No linter. Without `VITE_SUPABASE_*` the overview and app use `src/data/seed-tournaments.json`; admin is disabled.

## Architecture

Static multi-page Vite app (TypeScript, no UI framework) backed directly by Supabase; no custom server. UI text, README and commit messages are German (Swiss spelling, no «ß»).

- **Pages:** `index.html` → `src/main.ts` routes `?admin` to `AdminPage`, otherwise `OverviewPage`. `turnier.html?t=<slug>` → `src/turnier/main.ts` loads one tournament and calls `startApp(toAppData(t), t, sync)`.
- **Tournament app** (`src/turnier/app.js`, `app.css`): the original vibe-coded single-file coach app, kept as plain untyped JS wrapped in `startApp(D, T, S)`. All tournament-specific data comes from `D` (see `toAppData` in `src/lib/tournament.ts`). Lineups and timers stay in localStorage under `T.storage_prefix` (lineups are additionally shared in coach mode, see below); results are local too unless Supabase is configured (see shared results). Own team's knockout path is computed generically in `tigPath()` (group rank → follows winner/loser references; undecided games assume the winner path). Text overrides: `GENERIC` defaults + `TX_KEYS` mapping from `config.texts`.
- **Data model:** `src/lib/types.ts`. Header fields are DB columns; everything else is `config` (jsonb). Knockout slots are `{type:'group',group,pos}` or `{type:'winner'|'loser',game}`; `place` marks placement games (winner gets `place`, loser `place+1`).
- **Import from an official tournament site:** skill `.claude/skills/turnier-import/` writes `imports/<slug>.json` (gitignored, contains squad names), checked with `npm run check-tournament -- <file>` (`scripts/check-tournament.mjs`, loads `validateTournament` via Vite SSR); the user imports it in the admin («JSON importieren»), or applies it to an existing tournament with «JSON-Update» (`applyImport`: replaces header + config, keeps id/slug/storage_prefix/published, so PIN and results survive; `droppedGameNumbers` warns about missing game numbers). Tournament data never goes into migrations.
- **Official link:** `config.officialUrl` (http(s) only, checked in `validateTournament` and in app.js) is shown as «Turnierseite ↗» next to the back link.
- **Validation** (`validateTournament`) runs in the admin before saving; DB only checks formats/uniqueness.
- **Supabase** (`supabase/migrations/`): `tournaments` (public read where `published`), `turnier_admins` (admins get full access via RLS). Names are prefixed so the schema can share a project with halloween-map.
- **Shared results** (`supabase/migrations/20261129000000_results.sql`, `src/turnier/sync.ts`): `RES`/`PEN` in app.js are mirrored to `tournament_results` (keys `g<nr>` / `pen:<group>`, `value null` = tombstone). `saveRes`/`savePen` diff against `SYNCED` and push; `applyRemote` merges polled state (pending keys win; viewers drop unknown local keys, editors upload them). Writing needs the tournament PIN (RPC `set_result`, bcrypt hash in `tournament_pins`, rate limited) or an admin session; without it the counter is read-only. The PIN is optional (`20261130000000_optional_pin.sql`): without a PIN anyone may write to published tournaments; `S.pinRequired()` (RPC `result_pin_required`, cached as `<prefix>_pin_required`, unknown = required) tells the app. Coach mode vs. view-only: `viewOnly()` in app.js (`SHARED && !S.canEdit()`) hides lineup buttons, timer, coach settings and report; on open the app asks for the coach PIN (dialog «Nur ansehen» remembered as `<prefix>_view_only`). DB names still say «result pin». **Shared lineups** (`20261201000000_lineups.sql`): `LIN`, `PLAN_GAME_MODE`, `CAR_GAME_SCHED` per game mirrored as `lin:<gid>` / `mode:<gid>` / `sched:<gid>` in `tournament_lineups` (no table grants; only RPCs `get_lineups`/`set_lineup`, guarded by `result_pin_ok`), same queue as results (`isLineupKey` routes them); `pushLineups`/`applyRemoteLineups` in app.js mirror `pushChanges`/`applyRemote`. Only fetched when `S.lineupsShared()` (coach mode and RPC exists; a missing RPC keeps lineups local). Timers (`TIM`) and running carousel state (`CAR`) stay local; a remote lineup change drops a not-yet-started `CAR` entry. «Alles zurücksetzen» keeps shared lineups. Offline queue in localStorage `<prefix>_sync_pending`; tournament config cached as `turnierplan_cache_<slug>` for offline start.
- **Admin** (`src/pages/AdminPage.ts`): plain DOM via `h()` from `src/lib/dom.ts`; editor keeps a mutable draft and re-renders sections with `refresh(key)`. Team rows are converted to `config.teams/groups` in `syncTeams`. `?admin&edit=<slug>` opens the editor directly (linked from the app's «Mehr» tab in coach mode as «Turnier bearbeiten»; the param is removed via `history.replaceState`).
- **Legacy files** in `public/turniere/` keep old links working; do not edit them.

## App behaviour worth knowing

- The first tab (labelled with `teamShort`, e.g. «Pumas») lists **only the own team's games** (group games + its projected knockout path). «Alle Spiele» lists every game. Cards show both teams in schedule order via `matchupHtml()` (first-named = team A = kick-off/home side), own team highlighted; card scores follow the same order (`a : b`). The score counter dialog instead puts the own team on the left.
- First-named vs. second-named matters to coaches (kick-off, direction, bibs): `hint(g)` / `dirTribune`/`dirWall` texts depend on `mySide(g)`.
- Day-of status («live», «Nächstes», done cards, countdown) uses the real clock and `T.date`; screenshots and text comparisons change with the time of day.

## Pitfalls / lessons learned

- **The original app had bugs that the legacy files still contain** (e.g. a win by team B credited 3 points to team A, fixed in `groupStats`). Points are win 3 / draw 2 / loss 0 for all tournaments (`PTS_WIN`/`PTS_DRAW` in app.js); the legacy files still give 1 for a draw. Comparing against `public/turniere/` only proves equivalence, not correctness – check standings/points logic independently.
- **Postgres functions:** don't `raise` after writing something you want to keep (the whole call rolls back). That is why `set_result` returns `false` on a wrong PIN instead of raising – otherwise the failure counter for rate limiting would never be stored.
- **Deletes of shared results are tombstones** (`value = null`), never row deletes; otherwise devices with an old local state re-upload them. Admin «reset» therefore updates `value` to null.
- **Deploy order:** a new migration must be run in Supabase *before* merging code that needs it. With Supabase configured but a table missing, the app treats results as offline/read-only.
- New `app.js` features: keep it plain JS inside `startApp`; anything tournament-specific must come from `D`/`T`, never hard-coded (team names, group «A», field count, player count, game length, dates).

## Supabase setup & troubleshooting

Claude sessions have **no direct access** to the Supabase project. Provide SQL for the user to run in the Supabase SQL Editor instead.

- GitHub needs Actions **Variables** (not Secrets): `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`. The workflow reads `vars.*`; check the build log – empty values after `VITE_SUPABASE_URL:` mean the variables are missing.
- `VITE_SUPABASE_URL` is the bare project URL `https://<ref>.supabase.co` – **no `/rest/v1`**, no trailing slash. Symptom of a wrong URL: login `POST …/rest/v1/auth/v1/token` → 404.
- `VITE_SUPABASE_ANON_KEY` takes the new **publishable key** (`sb_publishable_…`) or the legacy anon key. Never the secret/service key (bypasses RLS, would be public in the bundle).
- Login `…/auth/v1/token` → 400 means wrong credentials or unconfirmed email. Useful SQL:
  ```sql
  select u.id, u.email, u.email_confirmed_at,
         exists (select 1 from public.turnier_admins a where a.user_id = u.id) as ist_turnier_admin
  from auth.users u order by u.created_at desc;

  update auth.users
  set encrypted_password = extensions.crypt('NeuesPasswort', extensions.gen_salt('bf')),
      email_confirmed_at = coalesce(email_confirmed_at, now())
  where id = '<user-id>';

  insert into public.turnier_admins (user_id) values ('<user-id>');
  ```
- Free-tier projects pause after about a week without traffic; check before a tournament.
- Privacy: squad first names are part of the public tournament config.

## Testing notes

- `src/lib/tournament.test.ts` checks seed validity, derivations and generators.
- When changing `app.js`, compare against the legacy files in `public/turniere/` (same storage prefixes, so injected localStorage results render the same) and click through lineup, timer, rolling subs, export and report (Playwright; Chromium is preinstalled).
- **SQL/RLS:** test migrations against a local Postgres 16 (`/usr/lib/postgresql/16/bin`, run as a non-root user) with a small Supabase stub: roles `anon`/`authenticated`, schema `auth` with `auth.users` and `auth.uid()` reading `current_setting('request.jwt.claim.sub', true)`, and pgcrypto in schema `extensions`. Reset the claim (`set request.jwt.claim.sub = ''`) before testing as anon – it survives `reset role`.
- **Admin/sync in the browser:** run a second dev server with fake env (`VITE_SUPABASE_URL=http://mock.supabase.test VITE_SUPABASE_ANON_KEY=x npx vite --port 5174 --bypass-lock`) and mock the endpoints with Playwright `context.route` (`/auth/v1/token`, `/rest/v1/tournaments`, `/rest/v1/turnier_admins`, `/rest/v1/tournament_results`, `/rest/v1/tournament_pins`, `/rest/v1/rpc/*`). `.single()`/`.maybeSingle()` send `Accept: application/vnd.pgrst.object+json`.

## Deployment & workflow

Push to `main` → `.github/workflows/deploy.yml` → GitHub Pages, served at `https://metaodi.ch/turnierplan/` (`VITE_BASE=/turnierplan/`). Supabase URL/key come from GitHub Actions *Variables*.

Small fixes go as separate, focused PRs against `main` (PR titles/descriptions in German). Database changes are new files in `supabase/migrations/` (never edit applied ones); mention in the PR that the user has to run them in the SQL Editor.
