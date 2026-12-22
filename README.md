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

## Pfeilerkennung
Verglichen werden ruhige Bilder vor und nach dem Wurf, beides entzerrt auf die Draufsicht. Gesucht wird die Spitze, nicht der Flight.
Ist die Kamera unsicher, fragt die App nach. Die Trefferquote lässt sich unter **Kamera einrichten > Trefferquote testen** messen.
OpenCV.js (13 MB) wird erst geladen, wenn die Kamera benutzt wird, und bleibt danach offline verfügbar. Bilder verlassen das Gerät nie.

## Zweites Gerät
Ein Gerät filmt, ein anderes zeigt an und steuert (**Zweites Gerät** im Menü, Kopplung per Code). Das Spiel läuft auf dem Anzeige-Gerät.
[PeerJS](https://peerjs.com) vermittelt nur den Kontakt und sieht dabei die Internetadressen. Bild und Spielstand gehen verschlüsselt direkt von Gerät zu Gerät, eine Umleitung über fremde Server ist abgeschaltet.
Zum Testen mit eigenem Vermittler auf `localhost`: `VITE_PEER=9000 npm run build`.

## Stand
Etappe 5 von 5 läuft: Spiel, Training, Computergegner (auch anpassend), Pfeilerkennung, zweites Gerät, Statistik, Heatmap, Trainingsplan, Erfolge und Datensicherung sind fertig. Die Kamera lernt aus bestätigten Testwürfen einen festen Versatz (`src/vision/learn.ts`) und übernimmt ihn nur, wenn er sich in der Kreuzprüfung bewährt.

Die Vergleichswerte der Schwächen-Analyse sind berechnet (`src/core/skill.ts`): Pfeile streuen gleichmäßig um den Zielpunkt, die Streuung folgt aus dem Average. In Simulationen wurde bei 3 bis 5 % der ausgeglichenen Spieler fälschlich eine Schwäche gemeldet.
