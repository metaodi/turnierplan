---
name: turnier-import
description: Legt aus einer offiziellen Turnierwebseite (z. B. turnieragenda.ch), einem PDF, Screenshot oder eingefügtem Spielplan ein Turnier für den Turnierplan an. Erzeugt eine geprüfte JSON-Datei, die im Admin über «JSON importieren» übernommen wird. Verwenden, wenn ein neues Turnier erfasst, ein Spielplan übernommen oder eine Turnier-URL importiert werden soll.
argument-hint: "<URL> [eigenes Team] [Kurzname] [Kader …]"
---

# Turnier aus offiziellem Spielplan anlegen

Ziel: eine JSON-Datei im Format `Omit<Tournament, 'id'>` (siehe `src/lib/types.ts`) in
`imports/<slug>.json`, die `npm run check-tournament` ohne Fehler besteht. Die Benutzerin
oder der Benutzer importiert sie danach im Admin (`?admin` → «JSON importieren»), prüft
die Angaben, setzt bei Bedarf den Resultat-PIN und speichert.

**Kein** Supabase-Zugriff, **keine** Migration: Migrationen sind nur für das Schema.
Turnierdaten gehen über den Admin, damit die Validierung läuft und der PIN gesetzt werden kann.
Nur falls ausdrücklich gewünscht: ein `insert … on conflict (slug) do update` wie in
`scripts/gen-seed.mjs` für den SQL Editor erzeugen.

`imports/` ist in `.gitignore`: die Datei enthält Kadernamen und wird nicht committet.

## 1. Angaben sammeln

Aus den Argumenten übernehmen, was schon da ist. Den Rest aus der Quelle lesen. Was dann
noch fehlt, **gesammelt in einer Rückfrage** stellen (AskUserQuestion, wo es feste
Optionen gibt; sonst eine kurze Liste). Nichts erfinden.

| Feld | Quelle / Standard |
| --- | --- |
| Turniername, Datum, Ort, Adresse, Kategorie | Turnierseite |
| `config.officialUrl` | die übergebene URL |
| Eigenes Team (welches Team im Spielplan?) | **fragen**, falls nicht eindeutig (Verein mit mehreren Teams!) |
| `team` (voller Name) | Name wie im Spielplan, ausser anders gewünscht |
| `config.teamShort` | **fragen** (z. B. «Pumas», «Tigers») |
| `config.squad` | **fragen** (Vornamen, eine Liste). Darf leer bleiben → dann im Admin ergänzen; die Datei besteht die Prüfung dann nicht, das ausdrücklich sagen |
| `config.gameMinutes` | Turnierseite/Reglement, sonst fragen |
| `config.positions` | Spielform: 4+1 → `["lw","rw","ld","rd"]`, 5+1 → `["lw","cf","rw","ld","rd"]`, 6+1 → alle sechs; fragen, wenn unklar |
| `config.splits` | `defaultSplits(gameMinutes)` aus `src/lib/tournament.ts` |
| `config.rollingIntervals` | `[2, 3]`, nur Werte < Spielzeit |
| `config.hall.fields` | `1` oder `2` (Hallenplan); höchste Feldnummer im Spielplan, maximal 2 |
| `published` | `false` (wird im Admin ohnehin auf false gesetzt) |

Spielt der Verein mit mehreren Teams am gleichen Turnier, pro eigenem Team eine eigene Datei
(gleicher Spielplan, anderes `ownTeam`, `team`, `teamShort`, `slug`, `storage_prefix`).

## 2. Spielplan lesen

1. URL abrufen (WebFetch bzw. web-fetch-Agent). Bei turnieragenda.ch: Spielplan-Seite
   `…/event/schedule/<id>`. Wenn die Seite die Daten per JavaScript nachlädt, im HTML nach
   JSON/API-URLs suchen und diese abrufen; auch verlinkte PDFs (Spielplan, Reglement) lesen.
2. Ist der Host gesperrt (Proxy 403, `ENOTFOUND`) oder die Seite leer: `read_documentation`
   (Topic `environment.network`) lesen und die Freigabe des Hosts vorschlagen, **oder** um
   den Spielplan als eingefügten Text, PDF oder Screenshot bitten.
3. Alle Spiele mit Nummer, Zeit, Feld, Gruppe, Team A/B übernehmen – **Reihenfolge der Teams
   exakt wie im Spielplan** (erstgenannt = `a` = Anstoss/Heimseite; das ist für die Trainer
   wichtig). Keine Spiele weglassen, auch nicht die der anderen Gruppen.

## 3. Umwandeln (Regeln von `validateTournament`)

- **Teams:** `teams: [{code, name}]` mit kurzen, eindeutigen Codes (2–4 Grossbuchstaben,
  z. B. aus den Initialen; bei Duplikaten Ziffer anhängen). `ownTeam` = Code des eigenen Teams.
  Der Name des eigenen Teams wird im Admin durch `team` ersetzt.
- **Gruppen:** `groups: [{name:"A", teams:[…]}]`, Reihenfolge wie auf der Seite. Jedes Team
  in genau einer Gruppe. Ohne Gruppen (alle gegen alle): eine Gruppe «A».
- **Gruppenspiele:** `{nr, time:"HH.MM", field, group, a, b}`; beide Teams in dieser Gruppe.
- **K.o./Platzierungsspiele:** `{nr, time, field, label, labelEn?, place?, a, b}`
  - Slot «1. Gruppe A» → `{type:"group", group:"A", pos:1}`
  - «Sieger Spiel 13» / «Verlierer HF 1» → `{type:"winner"|"loser", game:<nr>}` (nur Verweise auf K.o.-Spiele)
  - `place` bei Platzierungsspielen: Final `1`, Spiel um Platz 3 `3`, um Platz 5 `5` …
    (Sieger erhält `place`, Verlierer `place+1`). Halbfinals/Viertelfinals ohne `place`.
  - `label` deutsch wie im Spielplan («Halbfinal 1», «Spiel um Rang 3», «Final»), `labelEn` übersetzen.
  - Verweist ein Slot auf etwas, das das Modell nicht abbilden kann (z. B. «bester Gruppendritter»,
    Zwischenrunde), melden und gemeinsam eine Lösung finden.
- **Spielnummern** eindeutig über Gruppen- und K.o.-Spiele. Fehlen sie auf der Seite: in
  zeitlicher Reihenfolge durchnummerieren (gleiche Zeit → nach Feld).
- **Felder** 1–4. Feldnamen («Halle Nord») auf Nummern abbilden und die Zuordnung nennen.
- **Kopf:** `date` `JJJJ-MM-TT`, `start_time` `HH:MM` (erstes Spiel des Turniers),
  `slug` = `slugify("<datum> <name> <teamShort>")`, `storage_prefix` = Slug mit `_` statt `-`,
  höchstens 40 Zeichen. Gibt es den Slug schon in `src/data/seed-tournaments.json`, anpassen.
- **Texte** (`config.texts.de`, optional `en`): nur, was die Quelle hergibt, z. B. Regeln aus
  dem Reglement als `rules: [{title, body}]`, kurz und für Trainer am Spielfeldrand. Sonst
  leer lassen (die App hat generische Standardtexte).

Beispiele für vollständige Turniere: `src/data/seed-tournaments.json`.

## 4. Prüfen und übergeben

```bash
npm ci   # falls node_modules fehlt
npm run check-tournament -- imports/<slug>.json
```

Fehler beheben, bis die Prüfung grün ist (Ausnahme: leerer Kader, siehe oben). Danach kurz
zusammenfassen:

- Teams je Gruppe (eigenes Team markiert), Anzahl Spiele, die Spiele des eigenen Teams mit
  Zeit/Feld/Gegner, die K.o.-Struktur in einer Zeile
- Annahmen und Unsicherheiten (geschätzte Spielzeit, Feldzuordnung, Slot-Interpretation)
- Pfad der Datei und die nächsten Schritte: Datei herunterladen → Admin «JSON importieren» →
  prüfen → Resultat-PIN setzen → «Veröffentlicht» anhaken → speichern
- Gibt es das Turnier schon (gleicher Slug in der Turnierliste): im Admin «JSON-Update» in der
  Zeile des Turniers (oder «JSON importieren» → «Bestehendes aktualisieren»). Das ersetzt Kopfdaten
  und Konfiguration, behält Slug, Speicher-Präfix, Status, PIN und Resultate. Spielnummern
  nicht ändern, wenn schon Resultate eingetragen sind (Resultate hängen an `g<nr>`).

Die Datei nicht committen.
