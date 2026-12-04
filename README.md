# EarthTrip

Globo interattivo di Terra e Luna.

- Giorno nitido e notte con le sole luci delle città
- Confini, capitali, atmosfera e nubi
- Satelliti LEO, MEO e GEO/HEO da TLE Celestrak, con riserva offline
- Mari, crateri e siti Apollo
- Zoom e rotazione che rallentano vicino alla superficie

Interfaccia in italiano. I dati restano nel browser.
La copia statica per GitHub Pages è in `docs/`: `index.html`, `style.css`, il bundle versionato `app-v<N>.js`
(oggi `app-v27.js`), `sw.js` (cache `earthtrip-v<N>` più `earth-assets-v1` per texture e dati dei CDN), `manifest.json` e le icone.

## Sviluppo e build

- `npm run dev`: app di sviluppo (TanStack Start) su `http://localhost:8080`.
- `npm run build:docs -- 27`: rigenera `docs/` con `vite.client.config.ts` (bundle IIFE + `style.css` estratto),
  rinomina il bundle in `app-v27.js`, cancella i bundle precedenti, copia le icone della PWA da `public/` e aggiorna
  `index.html` e `sw.js`. Script: `scripts/build-docs.mjs`.
- `npm run lint`, `npm run typecheck`.
- Le versioni sono descritte in `CHANGELOG.md`.

## Difendi la Terra

- Al primo avvio un tutorial di 3 passi (globo, dock, Difendi la Terra); «Non mostrare più» lo salva nel browser.
- Cannone personale con quattro modalità (Singolo, Doppio, Mitra, Rosa; nessuna perfora: ogni colpo si ferma sul primo nemico), ognuna da sbloccare e da portare dal Liv. 1 al Liv. 12.
- Fino a 10 torrette: Cannone base, Lancia-missili e Mortaio. Ogni torretta in più costa il 25% in più; Cadenza, Gittata e Calibro valgono per tutte.
- Gittate (v28), unità di scena, dal punto di partenza del colpo; il cono sfuma a zero esattamente alla gittata reale e le torrette sparano solo ai bersagli dentro. Il raggio visibile di riferimento è la diagonale di mezzo schermo allo zoom di partenza (≈ 8,5 desktop, ≈ 9,9 telefono). Ogni arma arriva almeno al 25% anche sul telefono (base ≥ 2,5). Upgrade **Gittata** (livelli 1–12, base 75, +8% a livello, × 1,96 al massimo):

  | Arma | Base | Desktop / telefono | Massimo (Liv. 12, desktop) |
  | --- | --- | --- | --- |
  | Torretta Cannone | 2,8 | 33% / 28% | 5,5 (65%) |
  | Mortaio | 2,5 | 29% / 25% | 4,9 (58%) |
  | Testata Singolo | 2,9 | 34% / 29% | 5,7 (67%) |
  | Testata Rada | 2,6 | 31% / 26% | 5,1 (60%) |
  | Testata Grappolo | 2,5 | 29% / 25% | 4,9 (58%) |
  | Testata Ricerca | 3,2 | 38% / 32% | 6,3 (74%) |
  | Testata Termobarica | 2,5 | 29% / 25% | 4,9 (58%) |

- Il cannone personale non ha né linea né indicatore di gittata, solo il mirino (la sua gittata reale resta in `BALANCE.gun[…].range`).
- **Siluro** (v28): se il boss è colpibile ma fuori gittata di tutte le armi (cannone nella modalità in uso e ogni torretta, per distanza e cono) compare nell'HUD il comando «Siluro» (tasto **T** su desktop). Segue il boss, fa pochissimo danno e a ogni impatto accorcia l'orbita del boss di 3 unità, spingendolo verso la zona di tiro; un solo siluro in volo e ricarica di 6 s. Con il boss in gittata il comando sparisce. Valori in `BALANCE.torpedo`.
- Testate dei missili: Singolo, Rada, Grappolo, Ricerca, Termobarica. Più potenza, ricarica più lunga.
- Ogni livello costa base × 1,22^livello. Tutti i numeri del bilanciamento sono in `src/earth/defense-balance.ts`.
- Pulsante Pausa nell'HUD; la partita va in pausa da sola se la scheda passa in background.
- Bonus dai nemici: scudo, riparazione e Gelo. Col Gelo i nemici si fermano, mentre torrette, missili e scudo restano attivi.
- La partita si salva a fine ondata e si riprende dalla mini guida. Record e storico si salvano anche quando la Terra esplode.
- Il boss si annuncia, entra nello schermo e non si può colpire prima; orbita sempre fuori dall'orbita della Luna.
- Shop a schede (Cannone, Torrette, Missili), navigabile anche da tastiera.
- Nave tesoro (40% delle ondate dalla 2): attraversa lo schermo e spara alla Terra. Se la abbatti lascia una moneta che vale la prossima torretta Cannone base; va toccata entro 9 secondi.
- Prima del teletrasporto il boss manda in tilt il segnale e una freccia verde indica dove ricomparirà.
