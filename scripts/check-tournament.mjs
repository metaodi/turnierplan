// Prüft Turnier-JSON-Dateien (Format von «JSON importieren» im Admin) mit validateTournament.
// Aufruf: npm run check-tournament -- imports/2026-12-13-mein-turnier.json [weitere.json]
import { readFileSync } from 'node:fs';
import { createServer } from 'vite';

const files = process.argv.slice(2);
if (!files.length) {
  console.error('Aufruf: npm run check-tournament -- <datei.json> [...]');
  process.exit(2);
}

const server = await createServer({ configFile: false, logLevel: 'silent', server: { middlewareMode: true, hmr: false }, appType: 'custom' });
let failed = false;
try {
  const { validateTournament, toAppData } = await server.ssrLoadModule('/src/lib/tournament.ts');
  for (const file of files) {
    let t;
    try {
      t = JSON.parse(readFileSync(file, 'utf8'));
    } catch (err) {
      console.error(`✗ ${file}: kein gültiges JSON (${err.message})`);
      failed = true;
      continue;
    }
    const errs = validateTournament(t);
    if (errs.length) {
      failed = true;
      console.error(`✗ ${file}:`);
      errs.forEach((e) => console.error(`  - ${e}`));
      continue;
    }
    const d = toAppData({ id: t.slug, ...t });
    const own = d.games.filter((g) => g.a === d.team || g.b === d.team);
    console.log(`✓ ${file}: ${t.name} · ${t.team} · ${t.date}`);
    console.log(`  ${Object.keys(d.teams).length} Teams, ${Object.keys(d.groups).length} Gruppen, ${d.games.length} Gruppenspiele (davon ${own.length} eigene), ${d.ko.length} K.o.-Spiele, ${d.fields} Feld(er)`);
  }
} finally {
  await server.close();
}
process.exit(failed ? 1 : 0);
