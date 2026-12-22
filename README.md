# Dart-Zähler

Web-App zum Dartzählen auf Deutsch, für iPhone, iPad und Laptop. Alle Spielstände bleiben auf dem Gerät.

## Einmalig einrichten
1. Im Repository **Settings > Pages** öffnen und bei **Source** „GitHub Actions“ wählen.
2. Unter **Actions** den Ablauf „Testen und veröffentlichen“ öffnen und mit **Run workflow** starten.
3. Danach steht die Adresse unter **Settings > Pages**.
4. Die Adresse auf iPhone/iPad in Safari öffnen, dann **Teilen > Zum Home-Bildschirm**.

Jede Änderung auf `main` wird danach automatisch getestet und veröffentlicht.

## Auf dem eigenen Rechner starten
[Node.js](https://nodejs.org) 22 installieren, dann im Projektordner:

    npm install
    npm run dev

Die angezeigte Adresse (`http://localhost:5173`) öffnen. Tests: `npm test`.

## Aufbau
- `src/core`: Spiellogik (Felder, Finish-Wege, Spielstand, Ansagetexte), ohne Oberfläche
- `src/vision`: Bildverarbeitung (Kalibrierung, Entzerrung), ohne Oberfläche
- `src/ui`: Oberfläche
- `src/services`: Speichern, Sprachausgabe, Bildschirm wach halten
- `tests`: automatische Tests

## Stand
Etappe 3 von 5: Spiel mit manueller Eingabe, Training, Computergegner und Kamera-Kalibrierung.
