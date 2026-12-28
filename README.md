# Klavier

Eine Web-App fürs iPhone, mit der man Lieder Schritt für Schritt auf dem Klavier lernt.
Auf Deutsch, ohne Login und ohne eigenen Server. Lieder und Fortschritt bleiben auf dem Gerät.

- Eine Klaviatur zeigt, welche Tasten als Nächstes kommen: rechte Hand blau, linke Hand orange, mit Notennamen und Finger.
- Lieder trägt man selbst ein, indem man Tasten antippt.
- Geübt wird abschnittweise: erst rechts, dann links, dann beide. Dreimal hintereinander ohne Fehler heißt: sitzt.
- Die App wartet auf dich, oder die Tasten laufen in einem Tempo durch, das du einstellst.
- Läuft auch ohne Internet.

## Aufs iPhone

Gedacht für iOS 16.4 und neuer.

1. Die Adresse der App in Safari öffnen.
2. **Teilen** → **Zum Home-Bildschirm** → **Hinzufügen**.
3. Ab jetzt nur noch über das Symbol **Klavier** öffnen. Safari und die App auf dem Home-Bildschirm speichern getrennt.

## Veröffentlichen mit GitHub Pages

In den Einstellungen des Repos: **Pages** → **Deploy from a branch** → `main` und `/ (root)` → **Save**.
Nach ein bis zwei Minuten steht dort die Adresse.

## Entwickeln

Es gibt keinen Build und keine Abhängigkeiten, der Ordner ist die fertige App. Für Tests und Werkzeuge braucht man Node 22.

| Befehl | Was er macht |
| --- | --- |
| `npm start` | App unter http://localhost:8080 ausprobieren |
| `npm test` | Logik, Takt und Ton prüfen |
| `npm run e2e` | Die App in einem nachgestellten iPhone durchspielen (braucht Playwright mit Chromium) |
| `npm run build` | `sw.js` neu schreiben. Nach jeder Änderung nötig, sonst merkt die App nichts von der neuen Version |

## Klavierklang

[Salamander Grand Piano](https://github.com/sfzinstruments/SalamanderGrandPiano) von Alexander Holm,
Lizenz [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/).
Bearbeitet: jeder dritte Halbton, gekürzt, in der Lautstärke angeglichen, Mono, MP3.
