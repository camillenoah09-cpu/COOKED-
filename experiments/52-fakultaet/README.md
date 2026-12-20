# 52! Sekunden – interaktive Simulation

Statische Web-App, kein Build nötig: `index.html` im Browser öffnen (oder `npx serve .`).

- `core.js` – exakte Rechen-Engine (Brüche auf BigInt-Basis, keine Gleitkommazahlen im Rechenweg)
- `index.html` – Simulation, Visualisierungen, Rechenweg
- `test.js` – Tests der Mathematik: `node test.js`

Ergebnisse mit Standardparametern (exakt):

| Größe | Wert |
|---|---|
| 52! | 80 658 175 170 943 878 571 660 636 856 403 766 975 289 505 440 883 277 824 000 000 000 000 s |
| Dauer einer Erdumrundung | 4,0075·10¹⁶ Jahre = 1,26467082·10²⁴ s |
| Tropfen = Runden Etappe 1 | 2,664·10²⁵ |
| Etappe 1 | 1,067598·10⁴² Jahre ≈ 3,3691·10⁴⁹ s |
| Blätter / Runden Etappe 2 | 1 495 978 707 000 000 / 1 495 978 706 999 999 |
| Etappe 2 | ≈ 5,9951·10³¹ Jahre ≈ 1,8919·10³⁹ s |
| Anteil an 52! | ≈ 4,1770·10⁻¹⁹ |
| Vollständige Durchläufe in 52! | 2 394 069 057 447 345 812 |

Konventionen: Jahr = 365,25 d; N Wartezeiten pro Runde (vor jedem Schritt); erstes Blatt liegt vor der ersten Runde (Runden = Blätter − 1); nicht aufgehende Divisionen werden aufgerundet.
