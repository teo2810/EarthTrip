# EarthTrip

Globo interattivo di Terra e Luna.

- Giorno nitido e notte con le sole luci delle città
- Confini, capitali, atmosfera e nubi
- Satelliti LEO, MEO e GEO/HEO da TLE Celestrak (o dalla copia su jsDelivr), con riserva offline
- Mari, crateri e siti Apollo
- Sistema solare in 3D (v30, 3D dalla v31): pianeti, sonde e punti di Lagrange, con scheda dei dati NASA
- Zoom e rotazione che rallentano vicino alla superficie

Interfaccia in italiano. I dati restano nel browser.
La copia statica per GitHub Pages è in `docs/`: `index.html`, `style.css`, il bundle versionato `app-v<N>.js`
(oggi `app-v35.js`), `sw.js` (cache `earthtrip-v<N>` più `earth-assets-v1` per texture e dati dei CDN), `manifest.json` e le icone.

## Sviluppo e build

- `npm run dev`: app di sviluppo (TanStack Start) su `http://localhost:8080`.
- `npm run build:docs -- 31`: rigenera `docs/` con `vite.client.config.ts` (bundle IIFE + `style.css` estratto),
  rinomina il bundle in `app-v35.js`, cancella i bundle precedenti, copia le icone della PWA da `public/` e aggiorna
  `index.html` e `sw.js`. Script: `scripts/build-docs.mjs`.
- `npm run lint`, `npm run typecheck`.
- Le versioni sono descritte in `CHANGELOG.md`.

## Sistema solare esplorabile (v32)

- **Transizione continua.** «Sistema solare» non taglia più dal globo alla mappa: la camera parte dalla stessa vista del globo (Terra stessa dimensione e orientamento, nord in alto), la scena 3D compare sopra il globo e la camera si allontana (volo con curva smootherstep e distanza interpolata in scala logaritmica, 3,2 s). «Torna alla Terra» fa il percorso inverso (2,6 s) e solo alla fine dissolve sul globo. Con `prefers-reduced-motion` la transizione è istantanea.
- **Proporzioni vere.** Raggi di Sole, pianeti, lune principali e anelli sono quelli reali, in un modulo unico (`src/earth/bodies.ts`, con unit test: Giove/Terra ≈ 11,2; Sole/Terra ≈ 109; anello A di Saturno ≈ 2,27 R; Luna/Terra ≈ 0,273). I corpi hanno la stessa scala in entrambe le modalità.
- **Distanze non in scala, dimensioni in scala.** Scelta: distanza dal Sole `r = log10(1 + d/0,2 UA)` normalizzata (monotona, Mercurio ≠ Sole), dichiarata nella didascalia «Distanze non in scala · dimensioni in scala». Le orbite delle lune sono compresse (`y = x` fino a 4 raggi planetari, poi `4 + 3,5·ln(x/4)`, monotona) ma sempre fuori dal pianeta e dagli anelli. L'interruttore **Scala reale** usa distanze e dimensioni vere: i corpi diventano puntini con marcatore ed etichetta.
- **Volo sul pianeta.** Sfere 3D illuminate dal Sole (ombra degli anelli, atmosfere, inclinazione e rotazione IAU, rotazione accelerata ×3600), lune con etichette cliccabili e scheda, doppio clic o doppio tocco per volare su un pianeta, tasti **Vista d'insieme** e **Torna alla Terra**. Rotazione, spostamento e zoom con mouse e touch (pizzico, due dita).
- **Texture.** [Solar System Scope](https://www.solarsystemscope.com/textures/) (CC BY 4.0), 2k convertite in WebP e salvate in `public/textures/` (15 file, circa 1,1 MB; varianti 1k per i dispositivi leggeri). Si caricano solo quando il pianeta è sullo schermo (caricamento pigro) e il service worker le mette in cache solo al primo uso, senza precaricarle (`earthtrip-textures-v1`). L'attribuzione è nella scheda del pianeta e in quella della Luna. Mercurio, Venere, Marte, Giove, Saturno (+ anello), Urano, Nettuno, Sole e Luna hanno texture; le altre lune hanno **texture procedurali** (non sono foto); Terra come nel globo (CDN).
- **Prestazioni.** Origine mobile (floating origin) e piani near/far dinamici contro i salti numerici; sfere a 32/96 segmenti, risoluzione limitata a 1,5× sui dispositivi leggeri.
- Test: `src/earth/bodies.test.ts` (13 test) e, fuori dal repo, e2e Playwright `v32.mjs` (campiona la distanza camera durante la transizione).
- Barra Astro sotto i 480 px / finestre basse: il Pannello aperto non è più coperto dalla barra Astro.

## Sistema solare (v30)

Si entra dal pulsante **Astro** del dock (nessuna voce nuova). Con Astro attivo compare la **barra Astro** sopra il dock con tre controlli:

- **Scala vista**: Terra | Sistema solare. «Sistema solare» ferma il globo (nessun rendering) e apre una **mappa 3D** (v31) con three.js, la stessa libreria del globo, senza dipendenze nuove: Sole con bagliore, pianeti come sfere illuminate dal Sole, anelli di Saturno, otto orbite in prospettiva, fascia degli asteroidi e stelle (`src/components/solar-gl.ts`). **Trascinando si ruota la camera** (giro attorno al polo dell'eclittica e inclinazione 8°–90°), rotella, pizzico o i pulsanti (+, −) fanno lo zoom, Maiusc+trascina (o due dita) sposta la vista, «Inquadra tutto» rimette camera e zoom iniziali. La camera è una sola funzione pura (`project3` in `src/earth/solar.ts`): la usano sia three.js sia lo strato SVG sopra (etichette senza sovrapposizioni, rombi delle missioni, anelli di selezione, zone sensibili), così un clic su un pianeta apre la scheda anche a camera ruotata. Senza WebGL resta lo stesso disegno in SVG. Spegnere Astro riporta alla vista Terra e toglie la barra.
- **Missioni**: Terra | Sistema solare | Tutte. Filtro sull'**apogeo** ricavato dal TLE, `a·(1+e) − 6.371 km`: «Terra» tiene gli apogei ≤ 384.400 km (distanza media della Luna), «Sistema solare» quelli oltre, più le sonde interplanetarie e L1/L2, «Tutte» l'unione. Nella vista Sistema solare i satelliti terrestri collassano in un solo marcatore **Orbita terrestre**; quelli con apogeo oltre la Luna compaiono attorno alla Terra. Entrando nel Sistema solare il filtro è «Sistema solare»; tornando su Terra si riparte da «Tutte».
- **Distanze**: Compressa | Reale. Compressa (predefinita) è logaritmica, `r = log10(1 + d/0,2 UA)`, normalizzata su Nettuno = 1 (Mercurio 0,22 · Venere 0,31 · Terra 0,36 · Marte 0,43 · Giove 0,66 · Saturno 0,77 · Urano 0,91); Reale è lineare (la Terra sta a 1/30 del raggio di Nettuno: si usa lo zoom). I diametri dei corpi non sono in scala. Gli oggetti oltre 1,2 volte Nettuno (Voyager, New Horizons in scala reale) si fermano sul bordo, con linea tratteggiata e distanza in UA («fuori scala»).

**Scheda del pianeta**: è la stessa `.et-card` dei satelliti. Mostra distanza dalla Terra alla data simulata (astronomy-engine, con l'intervallo min–max), periodo orbitale, durata del giorno (solare e rotazione siderale), distanza dal Sole, asse, lune e tre curiosità. Sulla mappa, in stile Astro, l'asse inclinato e «Rotazione · …» (sul telefono e in orizzontale solo l'asse).

**Fonti dei dati**
- Pianeti: NASA NSSDC, *Planetary Fact Sheets* (https://nssdc.gsfc.nasa.gov/planetary/factsheet/): periodo orbitale, rotazione siderale, giorno solare, inclinazione dell'asse, distanze minima e massima dalla Terra, lune. Le fonti sono citate nei commenti di `src/earth/solar.ts`. Le posizioni alla data scelta sono calcolate con `astronomy-engine` (VSOP87), già dipendenza.
- **Sonde** (Parker Solar Probe, Europa Clipper, Psyche, Lucy, New Horizons, Voyager 1 e 2): **effemeridi reali**, tabella NASA/JPL Horizons (vettori di stato eliocentrici, eclittica J2000) inclusa nel bundle in `src/earth/probe-ephemeris.ts`, 2025-01-01 … 2031-01-01 (passo da 2 a 30 giorni, interpolazione lineare). L'app **non chiama alcun servizio esterno**: la tabella si rigenera a mano con `node scripts/gen-probe-ephemeris.mjs` (API pubblica gratuita di Horizons, nessuna chiave). Fuori dal periodo coperto la posizione è *indicativa* (le rotte di fuga proseguono in linea retta; la scheda lo dice). Limiti noti: Horizons non restituisce Parker da fine nov 2026 ad aprile 2027, quel tratto è riempito ripetendo il giro di 88 giorni prima (indicativo); Psyche è coperta fino a feb 2029.
- **L1 e L2** (SOHO, JWST): posizione *calcolata*, 1,5 milioni di km dalla Terra lungo la linea Sole–Terra; sullo schermo sono staccati dalla Terra di qualche pixel per leggerli.
- Nessun dato personale, nessun servizio a pagamento.

**CelesTrak** (v31): CelesTrak blocca per 2 ore gli indirizzi IP che scaricano troppo spesso (`403` «excessive downloads»). Dopo un 403 o 429 l'app salta CelesTrak per 2 ore (`localStorage`, chiave `earthtrip-celestrak-pausa`) e usa solo la copia su jsDelivr: i satelliti restano «TLE LIVE».

Test: `src/earth/solar.test.ts` (soglia dell'apogeo, scala logaritmica e reale, proiezione piatta e camera 3D, inquadratura in prospettiva, posizioni delle sonde, L1/L2, etichette) e, fuori dal repo, gli e2e Playwright `v30.mjs` e `v31.mjs` (barra, filtri, scheda, camera 3D, Pannello, nessuna sovrapposizione a 1366×768, 390×844 e 844×390).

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
