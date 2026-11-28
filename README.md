# Turnierplan

Turnier-Apps (Spielplan, Tabelle, Aufstellung, Timer) für die Hallenturniere der FC Thalwil Junioren.
Wird per GitHub Action auf GitHub Pages veröffentlicht; die Startseite listet alle Turniere.

## Struktur

```
turniere.json                 Konfiguration: Liste aller Turniere (erzeugt die Übersichtsseite)
turniere/                     eine eigenständige HTML-App pro Turnier und Team
scripts/build.py              baut die Website nach _site/
scripts/index.template.html   Vorlage der Übersichtsseite
.github/workflows/deploy.yml  Build + Deploy auf GitHub Pages bei jedem Push auf main
```

## Neues Turnier hinzufügen

1. HTML-Datei nach `turniere/` legen. Namensschema: `JJJJ-MM-TT-turniername-team.html`
   (nur Kleinbuchstaben, Ziffern und `-`), z.B. `2027-01-16-thalwil-cup-tigers.html`.
2. **Wichtig:** In der neuen Datei einen eigenen `localStorage`-Präfix verwenden
   (z.B. `pbc26_…`, `sohc26_pumas_…`). Alle Seiten laufen unter derselben Domain –
   bei gleichem Präfix würden sich Resultate/Aufstellungen verschiedener Turniere überschreiben.
3. Eintrag in `turniere.json` ergänzen:
   ```json
   {
     "datei": "2027-01-16-thalwil-cup-tigers.html",
     "turnier": "Thalwil Cup",
     "team": "FC Thalwil Tigers",
     "kategorie": "Junioren F",
     "datum": "2027-01-16",
     "beginn": "09:00",
     "ort": "Sporthalle Feld",
     "adresse": "Feldstrasse 1, 8800 Thalwil"
   }
   ```
   Pflichtfelder: `datei`, `turnier`, `team`, `datum`. Optional: `kategorie`, `beginn`, `ort`, `adresse`.
   Ort und Adresse werden auf der Übersicht als Google-Maps-Link angezeigt
   (gesucht wird mit «Ort, Adresse» – ohne Adresse nur mit dem Ort).
4. Push auf `main` – die Action baut und veröffentlicht automatisch.

Die Übersicht sortiert nach Datum; vergangene Turniere werden automatisch unter
«Vergangene Turniere» angezeigt, Turniere vom heutigen Tag erhalten ein «Heute»-Badge.

## Lokal testen

```sh
python3 scripts/build.py
python3 -m http.server -d _site
# → http://localhost:8000
```

## Einmalige Einrichtung GitHub Pages

Repository → *Settings* → *Pages* → *Build and deployment* → *Source*: **GitHub Actions**.
