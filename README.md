# Ökten Intelligence · Website

Statische One-Page-Website für Ökten Intelligence (KI-Beratung für den Mittelstand, Tuttlingen).
Reines HTML, CSS und JavaScript, ohne Build-Schritt.

- `index.html`: die Seite (Scroll-Hero auf Desktop, Standbild-Hero auf Handy und Tablet)
- `impressum.html`, `datenschutz.html`: Rechtliches (Platzhalter in eckigen Klammern noch ausfüllen)
- `assets/`: Bilder (KI-generiert) und selbst gehostete Schriften (Sora, Manrope, JetBrains Mono)

Lokale Vorschau: `python3 -m http.server` im Ordner starten und `http://localhost:8000` öffnen.

## Nur · Gebetszeiten & Quran (`nur/`)

Installierbare Web-App (PWA) ohne Build-Schritt:

- Gebetszeiten mit Countdown, lokal berechnet (7 Methoden, Asr Standard/Hanafī)
- Erinnerung X Minuten vor dem Gebet (Standard 15) als Benachrichtigung, plus Export als Kalender-Datei (.ics) mit Alarm
- Islamischer Kalender (Umm al-Qura) mit wichtigen Tagen und Gebetszeiten pro Tag
- Vers des Tages und alle 114 Suren auf Arabisch und Deutsch, mit Rezitation und Lesezeichen
- Qibla-Kompass mit Gerätesensor
- Standort per GPS, Ortssuche oder Koordinaten

Lokal testen: `python3 -m http.server` im Repo starten und `http://localhost:8000/nur/` öffnen.
