#!/usr/bin/env python3
"""Baut die statische Website nach _site/.

- liest turniere.json
- prüft, dass jede referenzierte Datei in turniere/ existiert
- kopiert die Turnier-Apps nach _site/turniere/
- erzeugt _site/index.html (Übersichtsseite)

Nur Python-Standardbibliothek, keine Abhängigkeiten.
Lokal testen:  python3 scripts/build.py && python3 -m http.server -d _site
"""
import datetime as dt
import html
import json
import re
import shutil
import urllib.parse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONFIG = ROOT / "turniere.json"
SRC_DIR = ROOT / "turniere"
TEMPLATE = ROOT / "scripts" / "index.template.html"
OUT = ROOT / "_site"

REQUIRED = ["datei", "turnier", "team", "datum"]  # optional: kategorie, beginn, ort, adresse
WOCHENTAGE = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"]
MONATE = ["Jan", "Feb", "März", "Apr", "Mai", "Juni", "Juli", "Aug", "Sept", "Okt", "Nov", "Dez"]


def fail(msg):
    print(f"FEHLER: {msg}", file=sys.stderr)
    sys.exit(1)


def load_config():
    try:
        cfg = json.loads(CONFIG.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as e:
        fail(f"{CONFIG.name} kann nicht gelesen werden: {e}")
    turniere = cfg.get("turniere") or []
    seen = set()
    for i, t in enumerate(turniere, 1):
        missing = [k for k in REQUIRED if not t.get(k)]
        if missing:
            fail(f"Turnier #{i}: Pflichtfeld(er) fehlen: {', '.join(missing)}")
        if not re.fullmatch(r"[a-z0-9][a-z0-9-]*\.html", t["datei"]):
            fail(f"Turnier #{i}: Dateiname '{t['datei']}' – nur a-z, 0-9 und '-' erlaubt, Endung .html")
        if t["datei"] in seen:
            fail(f"Datei '{t['datei']}' ist mehrfach eingetragen")
        seen.add(t["datei"])
        if not (SRC_DIR / t["datei"]).is_file():
            fail(f"Datei turniere/{t['datei']} existiert nicht")
        try:
            t["_date"] = dt.date.fromisoformat(t["datum"])
        except ValueError:
            fail(f"Turnier #{i}: ungültiges Datum '{t['datum']}' (erwartet JJJJ-MM-TT)")
        if t.get("beginn") and not re.fullmatch(r"\d{1,2}:\d{2}", t["beginn"]):
            fail(f"Turnier #{i}: ungültige Zeit '{t['beginn']}' (erwartet HH:MM)")

    unlisted = sorted({p.name for p in SRC_DIR.glob("*.html")} - seen)
    for name in unlisted:
        print(f"Warnung: turniere/{name} ist nicht in {CONFIG.name} eingetragen und wird nicht veröffentlicht")
    return cfg, turniere


def fmt_date(d):
    return f"{WOCHENTAGE[d.weekday()]}, {d.day}. {MONATE[d.month - 1]} {d.year}"


def maps_url(t):
    query = ", ".join(x for x in (t.get("ort"), t.get("adresse")) if x)
    return "https://www.google.com/maps/search/?api=1&query=" + urllib.parse.quote(query)


def card(t):
    e = html.escape
    meta = [f'<span class="date">{e(fmt_date(t["_date"]))}'
            + (f' · {e(t["beginn"])} Uhr' if t.get("beginn") else "") + "</span>"]
    if t.get("ort") or t.get("adresse"):
        label = e(t.get("ort") or t["adresse"])
        addr = (f'<span class="addr">{e(t["adresse"])}</span>'
                if t.get("adresse") and t.get("ort") else "")
        meta.append(
            f'<a class="place" href="{e(maps_url(t))}" target="_blank" rel="noopener"'
            f' title="In Google Maps öffnen">'
            f'<span class="pin" aria-hidden="true">📍</span>{label}{addr}</a>')
    kat = f'<span class="cat">{e(t["kategorie"])}</span>' if t.get("kategorie") else ""
    return (
        f'<article class="card" data-datum="{e(t["datum"])}">'
        f'<div class="card-main"><a class="team card-link" href="turniere/{e(t["datei"])}">{e(t["team"])}</a>'
        f'<span class="name">{e(t["turnier"])}</span>{kat}</div>'
        f'<div class="card-meta">{"".join(meta)}</div>'
        f'<span class="chev" aria-hidden="true">›</span></article>'
    )


def main():
    cfg, turniere = load_config()
    turniere.sort(key=lambda t: (t["_date"], t.get("beginn", ""), t["team"]))

    if OUT.exists():
        shutil.rmtree(OUT)
    (OUT / "turniere").mkdir(parents=True)
    for t in turniere:
        shutil.copy2(SRC_DIR / t["datei"], OUT / "turniere" / t["datei"])

    page = TEMPLATE.read_text(encoding="utf-8")
    page = (page
            .replace("{{TITEL}}", html.escape(cfg.get("titel", "Turnierpläne")))
            .replace("{{UNTERTITEL}}", html.escape(cfg.get("untertitel", "")))
            .replace("{{KARTEN}}", "\n".join(card(t) for t in turniere)))
    (OUT / "index.html").write_text(page, encoding="utf-8")
    (OUT / ".nojekyll").write_text("")
    print(f"{len(turniere)} Turnier(e) nach {OUT.relative_to(ROOT)}/ gebaut")


if __name__ == "__main__":
    main()
