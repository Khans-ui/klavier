# Regeln für die Arbeit an dieser App

- Immer nur einen Teil bauen, selbst testen, in einfachen Worten sagen, was am iPhone auszuprobieren ist, und auf das Okay warten.
- Vor dem Veröffentlichen fragen. Dieses Repo ist öffentlich: nichts Privates hinein.
- Alles auf Deutsch, ohne Login, ohne eigenen Server. Lieder, Videos und Fortschritt bleiben auf dem Gerät.
- Keine Noten bekannter Songs eintragen. Zum Testen reichen die C-Dur-Tonleiter und „Alle meine Entchen“.
- Videos kommen nie ins Repo. Kein Downloader.
- Der Ton vom Mikro wird nicht gespeichert und nirgends hingeschickt.

## Plan

1. **Tasten-Anzeige** (gebaut)
2. **Eigene Videos**: aus Fotos oder Dateien, Tempo 25/50/75 % bei gleicher Tonhöhe, Schleife, 3 Sekunden zurück, Zoom, Video und Klaviatur zusammen. Aus einem Video ein Lied machen, die Stelle im Video merken, beim Üben erst den Ausschnitt zeigen. YouTube und TikTok nur über die offiziellen Player zum Einbetten. Speicherbedarf zeigen, vor dem Löschen fragen.
3. **Zuhören übers Mikro**: erst einzelne Töne, dann Akkorde. Nur prüfen, ob genau die erwarteten Töne zu hören sind. Echo-Unterdrückung, Rauschfilter und automatische Lautstärke aus. Vorher auf das Klavier einstellen. Mikro nur an, während gespielt wird, App-Ton dann stumm. Unsicherheit zeigen, „Weiter“ per Hand geht immer. Mit künstlichen Klaviertönen testen und ehrlich sagen, wie oft es stimmt.
4. **Tasten aus dem Video vorschlagen**: erst auf ausdrücklichen Wunsch.

## Technik

- Reine ES-Module ohne Build. Nach jeder Änderung `npm run build` (schreibt `sw.js`), dann `npm test` und `npm run e2e`.
- `js/song.js` (Lied-Modell), `timeline.js` (Zeitachse), `excerpt.js` (Ausschnitt der Klaviatur) und `progress.js` sind reine Logik ohne Browser. Ansichten liegen in `js/views/`.
- Ein Lied ist unveränderlich, jede Änderung ergibt ein neues. Darauf beruhen „Rückgängig“ und das schnelle Neuzeichnen.
- Der Fortschritt hängt am Inhalt eines Abschnitts, nicht an seiner Stelle im Lied (`phaseKey`).
- iOS gibt Ton erst nach einem Tipp frei (`touchend`, nicht `pointerdown`), siehe `main.js` und `audio.js`.
- `index.html` hat eine strenge Content-Security-Policy. Eingebettete Player brauchen dort `frame-src`.
