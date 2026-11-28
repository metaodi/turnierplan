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
- **Tournament app** (`src/turnier/app.js`, `app.css`): the original vibe-coded single-file coach app, kept as plain untyped JS wrapped in `startApp(D, T, S)`. All tournament-specific data comes from `D` (see `toAppData` in `src/lib/tournament.ts`). Lineups and timers stay in localStorage under `T.storage_prefix`; results are local too unless Supabase is configured (see shared results). Own team's knockout path is computed generically in `tigPath()` (group rank → follows winner/loser references; undecided games assume the winner path). Text overrides: `GENERIC` defaults + `TX_KEYS` mapping from `config.texts`.
- **Data model:** `src/lib/types.ts`. Header fields are DB columns; everything else is `config` (jsonb). Knockout slots are `{type:'group',group,pos}` or `{type:'winner'|'loser',game}`; `place` marks placement games (winner gets `place`, loser `place+1`).
- **Validation** (`validateTournament`) runs in the admin before saving; DB only checks formats/uniqueness.
- **Supabase** (`supabase/migrations/`): `tournaments` (public read where `published`), `turnier_admins` (admins get full access via RLS). Names are prefixed so the schema can share a project with halloween-map.
- **Shared results** (`supabase/migrations/20261129000000_results.sql`, `src/turnier/sync.ts`): `RES`/`PEN` in app.js are mirrored to `tournament_results` (keys `g<nr>` / `pen:<group>`, `value null` = tombstone). `saveRes`/`savePen` diff against `SYNCED` and push; `applyRemote` merges polled state (pending keys win; viewers drop unknown local keys, editors upload them). Writing needs the tournament PIN (RPC `set_result`, bcrypt hash in `tournament_pins`, rate limited) or an admin session; without it the counter is read-only. Offline queue in localStorage `<prefix>_sync_pending`; tournament config cached as `turnierplan_cache_<slug>` for offline start.
- **Admin** (`src/pages/AdminPage.ts`): plain DOM via `h()` from `src/lib/dom.ts`; editor keeps a mutable draft and re-renders sections with `refresh(key)`. Team rows are converted to `config.teams/groups` in `syncTeams`.
- **Legacy files** in `public/turniere/` keep old links working; do not edit them.

## Testing notes

- `src/lib/tournament.test.ts` checks seed validity, derivations and generators.
- When changing `app.js`, compare against the legacy files in `public/turniere/` (same storage prefixes, so injected localStorage results render the same) and click through lineup, timer, rolling subs, export and report.

## Deployment

Push to `main` → `.github/workflows/deploy.yml` → GitHub Pages at `/turnierplan/`. Supabase URL/key come from GitHub Actions *Variables*.
