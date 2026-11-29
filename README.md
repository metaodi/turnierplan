# Turnierplan

Turnier-Apps (Spielplan, Tabelle, Aufstellung, Wechsel-Timer) für die Hallenturniere der FC Thalwil Junioren.
Die Turniere werden in einem Admin-Interface erfasst und in Supabase gespeichert; die Startseite listet alle
veröffentlichten Turniere. Gebaut mit Vite und TypeScript (ohne UI-Framework), ausgeliefert über GitHub Pages.

- Übersicht: `/` (veröffentlichte Turniere mit Datum, Ort und Google-Maps-Link)
- Turnier-App: `/turnier.html?t=<slug>`
- Admin: `/?admin`

## Wie es aufgebaut ist

| Pfad | Inhalt |
| --- | --- |
| `src/pages/OverviewPage.ts` | Übersichtsseite |
| `src/pages/AdminPage.ts` | Admin: Login, Turnierliste, Editor, Generatoren |
| `src/turnier/app.js`, `app.css`, `turnier.html` | Die Turnier-App. Ursprünglich eine eigenständige HTML-Datei pro Turnier; alle turnierspezifischen Daten kommen jetzt aus der Konfiguration |
| `src/lib/types.ts` | Datenmodell eines Turniers (`Tournament`, `TournamentConfig`) |
| `src/lib/tournament.ts` | Umrechnung Konfiguration → App, Validierung |
| `src/lib/generators.ts` | Spielplan-Generatoren (jeder gegen jeden, Platzierungsspiele, Halbfinals) |
| `src/data/seed-tournaments.json` | Die ersten drei Turniere (Tigers, Panthers, Pumas, 28.11.2026) |
| `supabase/migrations/` | Datenbankschema mit Zugriffsregeln (RLS) |
| `supabase/seed.sql` | Die mitgelieferten Turniere als SQL (aus der JSON-Datei generiert) |
| `public/turniere/` | Die ursprünglichen HTML-Dateien, damit alte Links weiter funktionieren |

Ein Turnier besteht aus Kopfdaten (Turnier, Team, Datum, Ort …) und einer Konfiguration: Kader, Feldpositionen,
Spielzeit, Blockaufteilungen, Teams und Gruppen, Gruppenspiele, K.o.-Spiele (Teams aus Gruppenrang oder als
Sieger/Verlierer eines anderen Spiels), Hallenplan und Texte (Deutsch, optional Englisch).

**Resultate** (inkl. Penalty-Entscheide in der Tabelle) werden in Supabase gespeichert und sind für alle sichtbar,
die das Turnier öffnen (Abgleich alle 15 Sekunden). Der **Trainer-PIN** ist optional und wird im Admin pro Turnier
gesetzt. **Mit PIN** fragt die App beim Öffnen danach: Mit PIN (oder als angemeldeter Admin) gibt es den
**Trainer-Modus** mit Aufstellungen, Timer, Trainerwerkzeugen und Resultat-Eingabe; «Nur ansehen» zeigt Spielplan,
Resultate und Tabelle (z. B. für Eltern). **Ohne PIN** haben alle mit dem Link den Trainer-Modus. Ohne Verbindung
bleiben Änderungen auf dem Handy und werden nachgeschickt.

**Aufstellungen und Wechselpläne** (Blöcke/Karussell, Wechselintervall) werden im Trainer-Modus ebenfalls in Supabase
gespeichert, damit mehrere Trainer auf ihren Geräten dasselbe sehen. Lesen und schreiben geht nur mit Trainer-PIN
(bzw. ohne gesetzten PIN für alle mit dem Link); in der Nur-Lese-Ansicht werden sie nicht geladen. Timer und der
laufende Karussell-Stand bleiben **nur im Browser** (localStorage), getrennt pro Turnier über den «Speicher-Präfix».

## Supabase einrichten

Es kann ein bestehendes Projekt verwendet werden (z. B. dasjenige der halloween-map): Alle Objekte haben eigene
Namen (`tournaments`, `turnier_admins`).

1. **Projekt anlegen** (oder bestehendes verwenden) auf supabase.com.
2. **Schema einspielen:** Im Dashboard unter *SQL Editor* die Dateien in `supabase/migrations/` der Reihe nach ausführen
   (`20261128000000_init.sql`, dann `20261129000000_results.sql`).
3. **Bestehende Turniere einspielen (optional):** Inhalt von `supabase/seed.sql` im SQL Editor ausführen.
4. **Registrierung deaktivieren:** *Authentication → Sign In / Providers → «Allow new users to sign up»* ausschalten.
5. **Admin-User anlegen:** *Authentication → Users → Add user* (E-Mail + Passwort, «Auto Confirm User» aktivieren).
   Bei einem gemeinsamen Projekt kann auch ein bestehender User verwendet werden.
6. **Admin freischalten:** Die User-ID (UUID) kopieren und im SQL Editor ausführen:
   ```sql
   insert into public.turnier_admins (user_id) values ('<user-uuid>');
   ```
7. **API-Werte** unter *Project Settings → API*: *Project URL* und *anon public key*.
8. **GitHub:** Im Repository unter *Settings → Secrets and variables → Actions → Variables* die Variablen
   `VITE_SUPABASE_URL` und `VITE_SUPABASE_ANON_KEY` anlegen, danach die Action «Deploy auf GitHub Pages»
   erneut laufen lassen (oder etwas auf `main` pushen).

Ohne diese Variablen zeigt die Seite die mitgelieferten Turniere aus `src/data/seed-tournaments.json` und das
Admin-Interface ist deaktiviert.

> **Gratis-Plan:** Supabase pausiert Projekte nach rund einer Woche ohne Zugriffe. Vor einem Turnier im
> Dashboard prüfen, ob das Projekt aktiv ist.

### Sicherheitsmodell

- Ohne Login sind nur **veröffentlichte** Turniere lesbar (RLS-Policy `tournaments_public_read`); schreiben ist nicht möglich.
- Admins (`auth.uid()` steht in `turnier_admins`) dürfen alles. Die Prüfung läuft in der Datenbank, nicht im Client.
- Unveröffentlichte Turniere sieht nur ein angemeldeter Admin, auch über den Vorschau-Link der App.
- Resultate (`tournament_results`) sind lesbar, wenn das Turnier veröffentlicht ist. Schreiben geht nur über die
  RPC `set_result`, die den PIN prüft (Admins ohne PIN; ist kein PIN gesetzt, darf jeder in veröffentlichte Turniere
  schreiben, `result_pin_required` sagt der App, ob ein PIN nötig ist). Der PIN liegt nur als bcrypt-Hash in `tournament_pins`,
  das ohne Login nicht lesbar ist. Nach 10 Fehlversuchen in 10 Minuten wird jede PIN-Prüfung abgelehnt.
- Gelöschte bzw. zurückgesetzte Resultate bleiben als Löscheintrag (`value = null`) stehen, damit Geräte mit altem
  Stand sie nicht wieder hochladen.
- Der *anon key* darf im Frontend stehen; die Daten schützt RLS.
- **Achtung Datenschutz:** Der Kader (Vornamen der Kinder) ist Teil des Turniers und damit für alle sichtbar,
  die den Link eines veröffentlichten Turniers kennen.

## Neues Turnier erfassen

1. `/?admin` öffnen und anmelden.
2. Am einfachsten ein ähnliches Turnier **duplizieren** – Kader, Texte und Spielmodus werden übernommen.
3. Datum, Turniername, Ort/Adresse anpassen. Kurzname (Slug) und Speicher-Präfix werden vorgeschlagen.
4. Teams und Gruppen erfassen (Kürzel + Name, eigenes Team markieren), danach Gruppenspiele und K.o.-Spiele:
   - **Spielplan generieren …** erzeugt «jeder gegen jeden»; danach mit dem offiziellen Spielplan abgleichen (Zeiten, Felder, Reihenfolge).
   - **K.o.-Phase generieren …** erzeugt Platzierungsspiele (1. A – 1. B um Rang 1 …) oder Halbfinals mit Final und Spiel um Rang 3.
5. Speichern, mit **Vorschau** prüfen und dann **veröffentlichen**.

Unter **Offizieller Turnierlink** lässt sich die Turnierseite des Veranstalters hinterlegen (z. B. der Spielplan
auf turnieragenda.ch). Die App zeigt sie oben neben «Alle Turniere» an.

### Mit Claude aus der Turnierwebseite

Im Repository liegt der Claude-Code-Skill `/turnier-import` (`.claude/skills/turnier-import/`). Aufruf z. B.:

```
/turnier-import https://www.turnieragenda.ch/de/event/schedule/42209 FC Thalwil Pumas, Kurzname Pumas, Kader: Lea, Mia, …
```

Claude liest den Spielplan, fragt fehlende Angaben nach (eigenes Team, Kader, Spielzeit, Spielform …) und
erzeugt `imports/<slug>.json`. Geprüft wird sie mit `npm run check-tournament -- imports/<slug>.json`. Die Datei dann im
Admin über **JSON importieren** übernehmen, prüfen, PIN setzen und speichern. `imports/` wird nicht committet (Kadernamen).
In Claude-Cloud-Sessions muss der Host der Turnierseite in der Umgebung freigegeben sein; sonst den Spielplan als
Text, PDF oder Screenshot mitgeben.

Der Speicher-Präfix sollte nach Turnierbeginn nicht mehr geändert werden, sonst finden die Handys ihre bereits
erfassten Resultate und Aufstellungen nicht mehr.

## Lokal entwickeln

```bash
npm install
cp .env.example .env   # optional; ohne Supabase-Werte laufen Übersicht und App mit den mitgelieferten Turnieren
npm run dev            # http://localhost:5173
npm test               # Vitest
npm run build          # Typecheck + Build nach dist/ (VITE_BASE für Unterpfad, z. B. /turnierplan/)
npm run seed           # supabase/seed.sql aus src/data/seed-tournaments.json neu erzeugen
```


## Deployment

Jeder Push auf `main` startet `.github/workflows/deploy.yml`: Tests, Build und Veröffentlichung auf GitHub Pages
(*Settings → Pages → Source: GitHub Actions*).
