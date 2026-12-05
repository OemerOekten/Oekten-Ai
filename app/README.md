# Nur als iOS- und Android-App

Die App ist eine Hülle (Capacitor 8) um die Web-App in `../nur`. Es gibt nur einen Code für Web, iPhone und Android.
In der App kommen die Erinnerungen über das Betriebssystem, also auch bei geschlossener App.

## Automatischer Build (GitHub Actions)

Bei jedem Push, der `nur/` oder `app/` ändert, läuft der Workflow **Nur App**:

- **Android:** baut eine installierbare Test-APK. Herunterladen: GitHub → Actions → letzter Lauf → Artefakt `nur-android-test-apk`.
  Auf dem Handy „Installation aus unbekannten Quellen“ erlauben und die APK öffnen.
- **iOS:** prüft, dass die App für den Simulator baut. Zum Testen auf dem iPhone und für den App Store braucht es Xcode auf einem Mac (oder einen signierten Cloud-Build).

## Lokal bauen

```bash
cd app
npm ci
npm run sync          # kopiert ../nur nach www/ und aktualisiert android/ und ios/
npm run open:android  # Android Studio
npm run open:ios      # Xcode (nur auf dem Mac)
```

Icons und Splash neu erzeugen (Quellbilder in `assets/`): `npm run assets`

## Was in der App anders ist als im Browser

| | Browser | App |
|---|---|---|
| Erinnerungen | nur solange geöffnet, sonst Kalender-Export | vom System geplant: Android 30 Tage, iPhone etwa 12 Tage im Voraus (iOS-Grenze: 64) |
| Standort | Browser-Abfrage | Systemabfrage (ungefähre Position reicht) |
| Schriften und Daten | offline über den Service Worker | direkt in der App enthalten |

## Vor der Veröffentlichung

1. Apple Developer Program (99 $/Jahr) und Google Play Console (25 $ einmalig). Als Firma braucht ihr eine D-U-N-S-Nummer.
2. Android: Upload-Schlüssel erzeugen und `npm run android:release` → `.aab` in die Play Console hochladen.
   Den Schlüssel sicher aufbewahren und **nie** ins Repository legen.
3. iOS: in Xcode Team und Signatur wählen → Product → Archive → an App Store Connect senden → TestFlight.
4. Datenschutzerklärung als öffentliche URL, Angaben zum Datenschutz in beiden Stores (Standort: ungefähre Position, nicht verknüpft, kein Tracking).
5. Rechte klären: offizieller Zugang für Diyanet-Zeiten, Lizenz der deutschen Quran-Übersetzung und der Rezitation, Markenprüfung für den Namen „Nur“.
6. Screenshots (iPhone 6,9″ und Android-Handy) und Store-Texte.
