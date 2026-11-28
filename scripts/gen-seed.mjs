// Erzeugt supabase/seed.sql aus src/data/seed-tournaments.json (die mitgelieferten Turniere).
// Aufruf: npm run seed
import { readFileSync, writeFileSync } from 'node:fs';

const tournaments = JSON.parse(readFileSync(new URL('../src/data/seed-tournaments.json', import.meta.url), 'utf8'));
const q = (v) => (v === null || v === undefined ? 'null' : `'${String(v).replace(/'/g, "''")}'`);

const rows = tournaments.map(
  (t) =>
    `  (${[q(t.slug), q(t.name), q(t.team), q(t.category), q(t.date), q(t.start_time), q(t.location), q(t.address), t.published ? 'true' : 'false', q(t.storage_prefix), `${q(JSON.stringify(t.config))}::jsonb`].join(', ')})`,
);

const sql = `-- Generiert mit \`npm run seed\` aus src/data/seed-tournaments.json – nicht von Hand ändern.
-- Spielt die mitgelieferten Turniere ein; bestehende Turniere mit gleichem Slug werden überschrieben.
insert into public.tournaments (slug, name, team, category, date, start_time, location, address, published, storage_prefix, config)
values
${rows.join(',\n')}
on conflict (slug) do update set
  name = excluded.name, team = excluded.team, category = excluded.category, date = excluded.date,
  start_time = excluded.start_time, location = excluded.location, address = excluded.address,
  published = excluded.published, storage_prefix = excluded.storage_prefix, config = excluded.config;
`;
writeFileSync(new URL('../supabase/seed.sql', import.meta.url), sql);
console.log(`supabase/seed.sql: ${tournaments.length} Turniere`);
