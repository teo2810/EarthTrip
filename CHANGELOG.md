# Changelog

## v37 — Movimento 360°, orbite 3D reali, Scala reale 1:1 e Tabellone in-app v36
- **Movimento 360° libero** (`src/earth/solar.ts`, `src/earth/solar-cam.ts`, `src/components/solar-view.tsx`): orientamento camera a quaternioni unitari (`orbitQuat`, `slerpQuat`, `basisFromQuat`) con rotazione continua oltre Polo Nord e Polo Sud senza gimbal lock né blocchi su desktop e touch; pan e zoom-sul-cursore sul piano focale 3D senza singolarità.
- **Orbite 3D reali di default + toggle «Appiattito»**: posizioni e curve orbitali mantengono le inclinazioni reali VSOP87 sull'eclittica (Mercurio ~7,0°, Venere ~3,4°, Marte ~1,85°, Giove ~1,3°, Saturno ~2,49°, Urano ~0,77°, Nettuno ~1,77°, Luna ~5,145°); pulsante «Appiattito» (desktop) / «2D» (mobile) accanto a «Scala reale» per proiettare le orbite sul piano eclittico (`Y = 0`).
- **Scala reale 1:1 astronomica**: raggi di Sole, pianeti, anelli e lune nella stessa esatta scala delle distanze orbitali (`1 f = 30,07 UA`), con origine mobile in float64 per ogni corpo e `near`/`far` dinamici (`far/near ≤ 8×10⁵`) per inquadrature ravvicinate senza clipping né z-fighting fino a Nettuno e ritorno; marcatori/etichette cliccabili da lontano.
- **Tabellone in-app con identità v36** (`src/components/arcade-leaderboard.tsx`, `src/styles/arcade-lb.css`): stessa estetica arcade cosmica della scheda PNG v36 (frame neon + angoli dorati, header `DIFENDI LA TERRA` / `EARTHTRIP` / `HIGH SCORES`, Hero #1 dorata con trofeo SVG e pillola onda, righe #02–#10 con barre energia segmentate proporzionali al #1, inserimento sigla 3 lettere coerente, zero overflow orizzontali anche con `999.999.999` su 320–1440 px, target ≥44 px).
- Build `docs/app-v37.js`, service worker `earthtrip-v37` (texture solo all'uso).

## v36 — Nuova scheda PNG del tabellone (1080×1350)
- **«Immagine»** (`src/earth/arcade-lb-image.ts`): nuova scheda 1080×1350 (4:5) fedele al concept di Lui, generata su canvas offline senza librerie: badge `DIFENDI LA TERRA`, `EARTHTRIP` dorato, `HIGH SCORES`, Hero dorata #1 con trofeo vettoriale (`RECORD #1 · CAMPIONE`, sigla, punti `4.200 PT`, `ONDA N`), orizzonte terrestre con torrette, laser, griglia prospettica e scanline CRT, footer `SFIDAMI SU teo2810.github.io/EarthTrip`.
- Adattamento per numero di record: 1 record con la Hero centrata sopra l'arco terrestre; 2–5 record con righe ariose #02–#05 e barre energia proporzionali al #1; 6–10 record con #02–#10 su due colonne compatte. Punteggi fino a `999.999.999` e ondate fino a 9999 senza sovrapposizioni (corpo ridotto, barra omessa se manca spazio); 0 righe mostra «NESSUN RECORD ANCORA» senza errori.
- Vista «Condiviso»: il badge diventa `DIFENDI LA TERRA · TABELLONE CONDIVISO`; record locali invariati. Nome file `earthtrip-record.png` e flussi di condivisione/download invariati.
- Build `docs/app-v36.js`, service worker `earthtrip-v36`.

## v35 — Condivisione del tabellone arcade (link e immagine)
- **Link `#lb=...`** (`src/earth/arcade-lb-share.ts`): top 10 codificato in base64url compatto (sigla, punti, ondata), decodifica rigorosa (max 10 righe, sigle 1–3 caratteri A-Z0-9, punti 0–999.999.999, ondata 1–9999, ordinamento decrescente, nessun HTML/script).
- **«Condividi link»**: condivisione nativa `navigator.share` se disponibile (annullamento silenzioso), altrimenti copia negli appunti con fallback classico e messaggio «Link copiato».
- **Vista «Condiviso»**: aprire un link `#lb=...` (all'avvio o con `hashchange`) apre il tabellone sulla scheda «Condiviso», separata da «I tuoi record»; i record locali non vengono mai modificati. Chiusura (×, CHIUDI, Esc, clic fuori) pulisce il fragment con `history.replaceState`. Link corrotti o vuoti: avviso «LINK DEL TABELLONE NON VALIDO», nessun errore.
- **«Immagine»** (`src/earth/arcade-lb-image.ts`): PNG 900×1120 in stile CRT arcade generato su canvas (titoli, top 10, primo posto evidenziato, footer `teo2810.github.io/EarthTrip`). Su dispositivi con file-sharing apre la condivisione nativa con il PNG; su desktop scarica `earthtrip-record.png` e, se possibile, lo copia negli appunti, con messaggio di esito.
- Barra azioni in fondo alla modale (target ≥44 px), disabilitata se il tabellone mostrato è vuoto; nella vista «Condiviso» condivide il tabellone mostrato. Azioni sempre visibili: scorre solo l'elenco; in orizzontale (altezza ≤30rem) elenco su due colonne.
- Build `docs/app-v35.js`, service worker `earthtrip-v35`.

## v34 — Interfaccia smartphone immersiva, Difesa mobile e navigazione Sistema solare
- **Interfaccia immersiva**: scena 3D sempre a schermo intero (overlay semitrasparenti blur su dock, Astro, pannelli e schede), auto-hide comandi dopo 3,5 s di inattività con risveglio al primo tocco (le schede aperte dall'utente non si chiudono a tempo), 4 icone d'angolo sempre visibili ed espandibili (LIVE, orario, coordinate, telemetria), tasto «Modalità immersiva» con uscita discreta o tocco/Esc, gesti mobile sicuri (1 dito orbita, 2 dita pizzico + pan, maniglia inferiore facoltativa).
- **Difendi la Terra su mobile**: HUD minimale semitrasparente in alto (Pausa, HP, punti sempre visibili; extra espandibili e attenuati durante la mira), mira diretta con tocco a camera bloccata, menu Pausa con Riprendi, Suoni on/off, Guida rapida, Ricomincia ed Esci.
- **Navigazione Sistema solare**: transizioni di camera cinematiche con easing, passaggio rapido «‹ ›» e swipe orizzontale sulla scheda (`Sole → Nettuno`), rotazione automatica leggera sul corpo inquadrato che si ferma al primo tocco, limiti zoom sicuri per corpo (inclusi anelli di Saturno), LOD etichette senza sovrapposizioni, hit test generoso e supporto completo a `prefers-reduced-motion`.

## v33 · 2026-12-17

- **Tabellone record arcade anni '90** (`src/earth/arcade-lb.ts`, `src/components/arcade-leaderboard.tsx`, `src/styles/arcade-lb.css`): pulsante **Tabellone** accanto a **Difendi la Terra** senza sovrapposizioni su desktop e mobile; modale top 10 CRT con inserimento sigla 3 lettere su nuovo record a fine partita e fallback in memoria se `localStorage` è bloccato; incluso nella build di `docs/`.
- **Sole selezionabile + sfera 3D Luna cliccabile**: il Sole si seleziona da sfera 3D, etichetta e cima dell'elenco **Pianeti**, con scheda NASA completa (distanza live ~150 mln km / ~1 UA, fotosfera, rotazione, raggio equatoriale 696.340 km, curiosità, «Inquadra», crediti CC BY 4.0) e zoom 3D senza clipping. Anche la sfera 3D della Luna apre direttamente la scheda Luna.
- **Navigazione 3D migliorata** (`stepDamping` in `src/earth/solar-cam.ts`): orbita con inerzia, pan con tasto destro (senza menu contestuale) o Maiusc+trascina, zoom a rotellina morbido con smorzamento, su mobile 1 dito orbita e 2 dita pizzico + pan insieme; rispetta `prefers-reduced-motion`.
- **Fix QA residui v32b**: N1 (360x640 e 375x667 con Astro + scheda: pianeta centrato e comandi dentro schermo), N2 (320x568 scena ampia e pianeti distribuiti), N3 (priorità etichette sui margini invisibili), N4 (voci elenco Pianeti 36–44 px al tocco, z-index sopra Astro), N5 (844x390 etichetta e scheda Nettuno senza tagli).
  - **v33b (QA giro 1)**: pizzico 2 dita su mobile atomico (`applyZoomAt` + `applyPanBy` sullo stesso stato camera), Luna centrata nella fascia visibile al tocco su 390x844 (hit-test live sincronizzato con `SolarGL`) e rimosso «1,00 × la Luna», 320x568 con Astro + scheda senza comandi coperti, Tabellone e × da 44 px con ripristino focus su chiusura, avviso `localStorage` bloccato e «NESSUN RECORD ANCORA» su una riga, limite zoom massimo con rotellina.
- Test: unit 143/143 (`arcade-lb.test.ts` + nuovi test Sole/Luna/N3/damping/pinch), e2e `v33.mjs` 42/42 + `v33b.mjs` 28/28 con 0 errori console. Service worker `earthtrip-v33` (texture solo all'uso).

## v32b · 2026-12-15 (QA giro 1)

- **Doppio clic affidabile**: la scheda si apre sopra la scena e non cambia scala né centro fra i due clic; il volo parte dopo la finestra del doppio clic (320 ms), poi il pianeta scivola nell'area libera accanto alla scheda. Doppio clic su X → vola su X con la scheda di X aperta.
- **Hit test unico** (`src/earth/solar-hit.ts`): distanza in pixel dal disco proiettato, pianeti prima delle missioni, etichette cliccabili; elenco **Pianeti** nei comandi.
- **844x390**: comandi in una colonna a icone che conta come ostacolo per l'inquadratura (nessun pianeta sotto un tasto). Telefono verticale: un'unica fascia di comandi in basso, scheda più bassa.
- Scheda: «Curiosità» richiudibili (chiuse sotto 960x760), «Inquadra» e crediti sempre visibili, «Raggio equatoriale», credito CC BY nella scheda Luna, curiosità senza numeri di lune.
- Service worker: texture messe in cache solo al primo uso (niente precaricamento di 1,1 MB).
- Avvio più fluido: shader compilati e texture della Terra decodificate (ImageBitmap) e inviate alla GPU a pezzi prima della transizione.
- Test: `solar-hit.test.ts` (9) + curiosità in `solar.test.ts`; e2e `v32b.mjs` (65).

## v32 · 2026-12-15

- **Transizione continua** Terra → Sistema solare e ritorno: nessun taglio, camera animata a partire dalla vista del globo; rispetta `prefers-reduced-motion`.
- **Proporzioni reali** (`src/earth/bodies.ts`): raggi di Sole, pianeti, lune principali e anelli veri; distanze compresse e dichiarate («Distanze non in scala · dimensioni in scala»); interruttore **Scala reale**; orbite delle lune compresse ma fuori da pianeta e anelli.
- **Volo sul pianeta**: sfere con texture Solar System Scope (CC BY 4.0, 15 file WebP ≈ 1,1 MB, caricamento pigro, lune procedurali dichiarate), atmosfere, anelli, lune con schede, doppio clic/tocco, **Vista d'insieme** e **Torna alla Terra**, pizzico e due dita.
- Barra Astro sotto i 480 px e finestre basse: il Pannello aperto non è coperto.
- Test: `bodies.test.ts` (13) ed e2e `v32.mjs`. Service worker: cache `earthtrip-v32` + `earthtrip-textures-v1`.

## v31 · 2026-12-10

- **«Finestra nera» su desktop.** Sotto i 960 px di larghezza (finestra non a tutto schermo o affiancata, zoom del browser al 125–150%) il **Pannello** usava il foglio del telefono: largo quanto la finestra, scuro, sopra il dock (z-index 7 contro 5). Copriva tutti i pulsanti, Pannello compreso, e si chiudeva solo con la X. Ora da 600×480 px in su è il riquadro a destra come su desktop. La sua altezza si ferma sopra la barra Astro e il dock: a 1366×650, la finestra tipica di un portatile 1366×768, copriva il gruppo «Distanze». Nella vista Sistema solare il Pannello aperto è un ostacolo per scena ed etichette, e la didascalia si ferma prima dei pulsanti di zoom. La barra Astro tra 480 e 767 px va a capo invece di uscire a sinistra.
- **Sistema solare in 3D.** È una mappa 3D come la Terra, con three.js già usato dal globo e nessuna dipendenza nuova:
  - Sole con bagliore, pianeti come sfere illuminate dal Sole, anelli di Saturno, orbite in prospettiva, fascia degli asteroidi e stelle;
  - trascinando si ruota la camera, rotella e pizzico fanno lo zoom, Maiusc+trascina o due dita spostano la vista;
  - «Inquadra tutto» rimette la camera iniziale; «Inquadra» nella scheda gira attorno al corpo scelto;
  - restano barra Astro, filtri Missioni, scheda pianeta, scala compressa e reale, etichette senza sovrapposizioni e le correzioni QA della v30.
  - Camera unica e pura (`project3`, `fit3d` in `solar.ts`): la usano three.js e lo strato SVG di etichette e zone sensibili. Senza WebGL resta il disegno SVG.
- **CelesTrak 403.** Le 8 risposte 403 di `celestrak.org/NORAD/elements/gp.php` c'erano anche nella v29 e prima: il codice di download è lo stesso dalla prima versione. Sono il blocco per IP di CelesTrak («excessive downloads», revocato dopo 2 ore senza richieste), non CORS né user agent: la risposta ha `Access-Control-Allow-Origin: *`. I satelliti erano comunque «TLE LIVE» dalla copia su jsDelivr. Ora dopo un 403 o 429 CelesTrak si salta per 2 ore: niente errori ripetuti e meno carico sul loro server.
- Test: `solar.test.ts` (24 test: camera 3D e inquadratura in prospettiva) ed e2e `v31.mjs`:
  - Pannello a 11 misure desktop, DPR 1,25–2, tutorial e SW v30 → v31;
  - camera 3D: canvas WebGL, rotazione, zoom e pizzico, clic sul pianeta, filtri, ripiego senza WebGL;
  - pausa CelesTrak.
- Service worker: solo il nome della cache (`earthtrip-v31`), rete-prima, senza `skipWaiting` né ricarica automatica.

## v30 · 2026-12-10

- **Sistema solare.** Entrata dal pulsante **Astro** esistente (nessuna voce nuova nel dock). Con Astro attivo compare la **barra Astro** sopra il dock con tre controlli: **Scala vista** (Terra | Sistema solare), **Missioni** (Terra | Sistema solare | Tutte), **Distanze** (Compressa | Reale). Spegnere Astro riporta alla vista Terra e toglie la barra; la barra non c'è in «Difendi la Terra».
- Vista Sistema solare: scena SVG dall'alto con Sole, otto orbite (calcolate dalle posizioni reali), fascia degli asteroidi, pianeti alla data simulata, trascinamento, zoom (rotella, pizzico, pulsanti) e «Inquadra». Scala **compressa** (logaritmica, Nettuno = 1) di default; **Reale** lineare. La scena 3D della Terra si ferma mentre la vista è aperta.
- **Filtro missioni** sull'apogeo dei TLE (`a·(1+e) − 6.371 km`): Terra ≤ 384.400 km, Sistema solare oltre + sonde e L1/L2, Tutte. Vale anche sul globo (con Astro attivo). Nella vista Sistema solare i satelliti terrestri sono un solo marcatore «Orbita terrestre».
- **Sonde**: Parker Solar Probe, Europa Clipper, Psyche, Lucy, New Horizons, Voyager 1 e 2 da una tabella **JPL Horizons** inclusa nel bundle (`src/earth/probe-ephemeris.ts`, generata da `scripts/gen-probe-ephemeris.mjs`), nessun servizio esterno a runtime; SOHO · L1 e JWST · L2 calcolati. Fuori dal periodo coperto (2025–2031) la scheda dice «indicativa».
- **Scheda pianeta** con la stessa `.et-card` dei satelliti: distanza dalla Terra (con intervallo), periodo orbitale, durata del giorno, distanza dal Sole, asse, lune, tre curiosità; sulla mappa asse inclinato e rotazione in stile Astro. Dati NASA NSSDC (Planetary Fact Sheets). Schede anche per sonde, L1/L2 e «Orbita terrestre».
- Test: `solar.test.ts` (17 test unitari) ed e2e `v30.mjs` (307 verifiche, con layout senza sovrapposizioni a 1366×768, 390×844 e 844×390).
- Service worker: solo il nome della cache (`earthtrip-v30`), rete-prima, senza `skipWaiting` né ricarica automatica.

## v29 · 2026-12-04

- Shop di fine ondata: pannello a misura fissa per tutte le schede (intestazione, barra delle schede e piè di pagina fermi; scorre solo il contenuto). Su Missili il riquadro non si rimpicciolisce più né si centra in verticale.
- Barra delle schede a quattro colonne di larghezza uguale, pillola attiva insetta che non copre le etichette né il bordo (anche a 390).
- Pulsante **Indietro** sempre visibile: torna alla scheda precedente, spento (ma visibile) sulla prima. Dalla scheda Missili senza lancia-missili, **Vai alle Torrette** apre quella scheda.
- Grafica: font sans nello shop, mono solo per i numeri (punti, prezzi, livelli); spaziatura uniforme; scrollbar con `scrollbar-gutter` che non copre le card; pulsanti prezzo allineati a larghezza fissa. A Liv. 0 gli upgrade mostrano «Prossimo: +8%» (o −8%) invece di ±0%.
- Service worker: cache `earthtrip-v29`, rete-prima, senza `skipWaiting` né ricarica automatica.

## v28 · 2026-12-04

- **Gittate ridotte.** Le armi coprivano quasi tutto lo schermo già a livello base (cannone torretta 16, mortaio 5,8, testate 4,35–22), così nessuno comprava la portata. Nuove gittate base in `BALANCE`: cannone torretta 2,8 (era 16), mortaio 2,4 (era 5,8), testate Singolo 2,9 (16), Rada 2,6 (14), Grappolo 2,5 (4,35), Ricerca 3,2 (22), Termobarica 2,5 (7,5); mortaio 2,5 (era 5,8, poi 2,4). Sono almeno il 25% del raggio visibile anche sul telefono (diagonale di mezzo schermo allo zoom di partenza: ≈ 8,5 desktop, ≈ 9,9 telefono verticale; base minima 2,5). Prima di questa versione cannone, Rada, Ricerca e Singolo non avevano un limite reale (il colpo volava fino a fine schermo) e le torrette sparavano a qualsiasi bersaglio nel cono: ora il colpo si spegne alla gittata e la torretta spara solo ai bersagli dentro la gittata (distanza dal punto di partenza del colpo, RIM + 0,28). Mortaio coerente: la bomba cade sul bersaglio (minimo 0,6, massimo la gittata) e il filtro usa la stessa distanza. Il cono sfuma a zero esattamente alla gittata reale.
- **Nuovo upgrade Gittata** (scheda Torrette, accanto a Cadenza e Calibro): vale per tutte le torrette, 12 livelli, costo base 75 × 1,22^livello, gittata × (1 + 0,08 × livello), cioè × 1,96 al massimo. Al massimo il cannone arriva a 5,5 (65% del raggio visibile su desktop), il mortaio a 4,9. In interfaccia si usa sempre «Gittata», non «Portata». Salvato con la partita (`turretRange`; i salvataggi vecchi valgono 0). Nota: l'upgrade di portata non esisteva ancora; la gittata era fissa.
- **Cannone personale: solo il mirino.** Tolta la linea di mira sfumata e ogni indicatore di gittata. La gittata reale dei suoi colpi non cambia (`BALANCE.gun[…].range`).
- **Siluro contro il boss fuori gittata.** Se il boss (ad es. il Satellite Madre al bordo dello schermo) non è raggiungibile da nessuna arma (cannone nella modalità in uso e torrette, per distanza e cono), nell'HUD compare «Siluro · boss fuori gittata» (tasto T su desktop; sparisce con il boss in gittata). Il siluro parte dalla Terra, segue il boss, ignora gli scudi, fa 0,2 di danno e a ogni impatto accorcia l'orbita del boss di 3 unità (`b.pull`): il boss si avvicina fino a entrare nella zona di tiro, mai oltre l'orbita lunare. Un solo siluro in volo, ricarica 6 s, gratis. Con la Madre al massimo zoom bastano 2–5 lanci anche su telefono in orizzontale. Valori in `BALANCE.torpedo`.
- Test: `turret-modes.test.ts` (gittate, upgrade Gittata, siluro) e script e2e `v28.mjs` (coni = gittata, nessuna linea del cannone, mirino, upgrade Gittata, torrette che non sparano fuori gittata, siluro: comando visibile/nascosto, ricarica, il boss 7 entra in gittata e viene colpito dal cannone).
- QA Sara: mortaio, Grappolo e Termobarica alzati a 2,5 (≥ 25% anche a 390); testo del lancia-missili senza «gittata più lunga»; siluro nella guida; «Liv. 12» non va a capo; un solo termine in interfaccia, «Gittata».
- Service worker: solo il nome della cache (`earthtrip-v28`), rete-prima, senza `skipWaiting` né ricarica automatica.

## v27 · 2026-12-03

- Piazzamento delle torrette: sul desktop la torretta fantasma non insegue più il mouse dopo il clic. Il primo clic fissa la posizione (anello pieno, verde se valida, rossa se troppo vicina a un'altra torretta), un nuovo clic la sposta, **Conferma** la piazza (con il prezzo) e **Annulla** la scarta. Prima del primo clic il fantasma segue il cursore, così si vede dove andrà. Conferma resta spenta finché la posizione non è fissata e valida. Sul telefono il tocco fissa e il trascinamento sposta, con gli stessi pulsanti Conferma e Annulla.
- Linea di mira e coni: sfumano fino a trasparente alla gittata reale dell'arma. La lunghezza si ricava dalle costanti di gittata (`BALANCE.gun[…].range`, `BALANCE.turrets.cannon.range`, `BALANCE.turrets.mortar.reach`, `BALANCE.missiles[…].range`), tagliata a `BALANCE.aim.maxLen` (12). Il cannone ha ora una linea di mira; i coni delle torrette, prima lunghi 3,4, ora arrivano fin dove arriva il colpo. Per tornare a 3,4 basta `aim.maxLen: 3.4`. Le gittate che prima erano numeri nel codice (cannone torretta 16, testate) ora stanno in BALANCE.
- Modalità di fuoco per singola torretta: toccando una torretta (o da «Le tue torrette» nella scheda Torrette dello shop) si apre un pannello. Una sola modalità per torretta; cambiarla costa il 60% del prezzo della nuova, la stessa non si ricompra. Cannone: Raffica 110 (3 colpi di fila al 75% del danno, intervallo ×2), Perforante 130 (attraversa 3 nemici, danno 75%), Rallentante 120 (nemici colpiti a passo ridotto per 2,4 s, danno 80%; i boss non rallentano), Esplosiva 150 (scheggia ad area, 55% del danno, raggio 0,6; le esplosioni già ad area +35%; danno 85%). Mortaio e lancia-missili: tutte tranne Perforante. Il cono e un pallino sulla torretta prendono il colore della modalità. Valori in `BALANCE.turretModes`; logica in `src/earth/turret-modes.ts` con test unitari (`turret-modes.test.ts`).
- Audit UI (Lui): **dock** a destra su desktop (`right: 1rem`, 34rem) e riga «TERRA · KM» a sinistra senza sovrapposizioni; pannello **Controlli** sotto il pulsante Difendi (`top: 7.4rem`, 22,5rem, z-index 32, interruttori su due colonne); **Conferma/Annulla** accanto alla torretta (12 px sotto, sopra se vicino al bordo basso, dentro i bordi laterali) su desktop, barra in basso sul telefono; **Invio** conferma, **Esc** annulla; Conferma spenta con «Troppo vicina» (colore `#8ea0b5`, non sbiadita), cursore «vietato», fantasma al 70% con anello di gittata tratteggiato (`#9dffe8`, rosso `#ff8d7c` se non valida); **pannello torretta** a destra (22rem) o foglio dal basso (70dvh) con intestazione «Torretta N di M», statistiche (Danno, Cadenza, Gittata, Cono), **bersaglio** (Più vicino, Più forte, Primo, Ultimo, Boss; radiogroup con frecce) e **modalità di fuoco** (Raffica, Perforante, Rallentante, Esplosiva); Esc chiude e il focus torna dov'era. Il bersaglio sceglie chi colpire tra i nemici nel cono (tutte le torrette, cannone compreso, ora sparano al bersaglio scelto dentro il cono); è salvato con la partita (`target`), i salvataggi vecchi ripartono da Più vicino. Scheda ISS chiusa cambiando vista; striscia HUD al massimo 40rem e senza TLE/FPS/orologio in difesa; guida in orizzontale con sfumatura in fondo e testo 0,85rem; zoom da 44 px; testi a 12 px (11 px solo etichette astronomiche e zoom); etichette del globo nascoste vicino al lembo; barra della mappa al massimo 36rem.
- QA: il focus in difesa passa alla scena (`.et-stage`, `tabindex="-1"`, senza riquadro visibile). **Invio** non attiva più Esci se non c'è un piazzamento fissato; conferma solo una posizione già fissata e valida. Mentre il pannello della torretta è aperto lo zoom si nasconde. Il chip Conferma/Annulla si capovolge rispetto al bordo alto della HUD, con z-index 36, e resta cliccabile. In orizzontale la scheda ISS resta dentro lo schermo e scorre internamente. La linea di mira e i coni arrivano a opacità 0 alla gittata reale dell'arma (niente taglio a `aim.maxLen`). Testo «danno all'80%» (e le altre elisioni al/all'). Sulla barra mobile Conferma e Annulla hanno larghezza fissa e la barra un'altezza minima, così non saltano tra valido e non valido. In orizzontale il pannello torretta sta di lato (non copre la Terra) e mostra Bersaglio. A 390 c'è più spazio tra i pulsanti dei Controlli e «Offset temporale».
- Salvataggi: ogni torretta salva la sua modalità (`mode`); i salvataggi della v26 non la hanno e restano validi (nessuna modalità), valori sconosciuti o non adatti al tipo diventano «nessuna».
- Service worker: solo il nome della cache (`earthtrip-v27`), rete-prima, senza `skipWaiting` né ricarica automatica.

## v26 · 2026-11-29

- Asteroide Anomalo, nucleo instabile, più debole e più lento in media. Il nucleo ora segue un ciclo: **fase lenta** di 4 s (si colpisce, il punto debole si scopre dopo 0,8 s), **avviso** di 0,7 s (nucleo arancione che pulsa, freccia sulla direzione dello scatto, testo «Scatto in arrivo!», punto debole chiuso) e **scatto** di 0,55 s con rimbalzo di quota. La velocità angolare media scende da 0,55 rad/s fissi a circa 0,3 (0,2 nella fase lenta, 1,5 nello scatto). Nucleo con meno vita (`coreHpFrac` 0,42 invece di 0,7), danno fuori dal punto debole ×0,75, laser e pioggia più rari nella fase 2 (`coreAttackMult` 1,6). Tutti i valori sono in `BALANCE.boss.anomalo`.
- Shop, nuova scheda **Terra**: *Riparazione* (+25 HP, 45 punti, +30% a ogni acquisto, tetto 400, al massimo 10 per partita) e *Scafo rinforzato* (+10 HP di vita massima per livello, fino a 5 livelli, da 90 punti con +45% a livello). L'HUD e il pannello mostrano la vita sulla vita massima. I valori sono in `BALANCE.life`. I salvataggi vecchi restano validi: `hullLevel` e `healBought` mancanti valgono 0, i valori fuori scala vengono riportati nei limiti.
- Laser del boss leggibile: durante il preavviso (0,8 s) compare «Laser! Sposta la mira» e un settore rosso mostra l'area che il raggio spazzerà; mentre passa il testo diventa «Laser in corso: resta fuori dal raggio» (o «Esci dal raggio!» se il cannone è dentro). Quando colpisce il cannone: lampo rosso dello schermo, numero «−3 HP» sul cannone e scritta «Colpito dal laser! −3 HP» (o «Lo scudo lo ha assorbito»). Con la riduzione del movimento il lampo è più tenue e le scritte restano ferme. La scheda «Laser del boss» nello shop (scheda Terra) lo spiega; numeri in `BALANCE.boss.laser` (`zoneOuter`, `zoneAlpha`, `hitFlash`, `hitMsg`).
- Nessuna modifica al service worker oltre al nome della cache (`earthtrip-v26`): rete-prima, senza `skipWaiting` né ricarica automatica.

## v25 · 2026-11-26

- Doppio caricamento all'apertura: la causa era lo script di registrazione del service worker. Dalla v20 il nuovo SW chiamava `skipWaiting()` e la pagina, a ogni `controllerchange` con un SW già installato, si ricaricava da sola (`location.reload()`): chi riapriva l'app dopo un rilascio vedeva il primo avvio e, pochi secondi dopo, un secondo. Ora la pagina si limita a registrare il SW, il nuovo SW non usa `skipWaiting` e prende il controllo al prossimo avvio. L'HTML resta rete-prima, quindi i file nuovi arrivano comunque subito. Verificato su profilo nuovo e su profilo con un SW precedente (un solo documento caricato).
- Vista di default leggera: confini, capitali e atmosfera; satelliti solo in orbita bassa (ISS, Tiangong, Hubble, scientifici e qualche Starlink) con le tracce dei principali. Nubi, luci notturne, MEO, GEO/HEO e dettagli lunari restano attivabili dal pannello. Le scelte dell'utente si salvano (`earthtrip-flags`, solo gli interruttori toccati) e hanno la precedenza.
- Scheda del satellite: a cosa serve, missione, operatore e lancio. Tabella statica per i satelliti noti (ISS, Tiangong, Hubble, Starlink, GPS per serie, Galileo, GLONASS, Sentinel, NOAA, GOES, Meteosat, Himawari, Terra, Aqua, Aura, Landsat, TESS, Fermi, Swift, Chandra, XMM, IXPE, Hinode, INTEGRAL) con ripiego generico per categoria e orbita. I campi incerti sono omessi.
- Sigle LEO, MEO, GEO, HEO, SSO e GNSS: spiegazione in italiano al passaggio del mouse, alla tastiera o con un tocco, più una mini legenda con una riga per sigla nel pannello Satelliti.

## v24 · 2026-11-26

- Nuovo sistema dei boss al posto del vecchio, alternati per ondata: **Satellite Madre** (dispari) e **Asteroide Anomalo** (pari).
- Satellite Madre: orbita ellittica fissa, adattata allo schermo e fuori dall'orbita lunare. Ha 3 scudi direzionali che ruotano (uno frontale, due laterali): i colpi che li prendono rimbalzano. Durante la carica dell'attacco pesante il frontale si apre e lascia scoperto il nucleo; a fine carica parte una raffica.
- Asteroide Anomalo: nella fase 1 è una corazza che si frantuma dopo N colpi. Nella fase 2 esce un nucleo instabile che salta tra quote vicine e lontane con un rimbalzo, e lo zoom lo regola il giocatore con lo slider.
- Attacchi comuni: un laser che spazza lentamente un arco e danneggia la Terra se il cannone resta nel raggio, e una pioggia di asteroidi piccoli dai bordi, fatta con i detriti normali.
- Punto debole dinamico: si scopre ogni pochi secondi ed è annunciato da un suono di carica sintetizzato con WebAudio. Lì il colpo fa critico ×3 (scritta «CRITICO ×3» e lampo); altrove fa danno ridotto (scintilla) o rimbalza. Con la riduzione del movimento la scritta resta ferma e non ci sono lampi né scosse.
- Restano le regole di prima: niente perforazione, il boss in ingresso blocca i colpi senza danno, la rotazione della Terra viene ripristinata all'uscita. I numeri in `BALANCE.boss` sono quelli tarati da Math_Calc (hpBase 30, hpPerWave 28, critMult 3, offMult 0,5, weakEvery 6, weakOpen 2,4, armorHitsBase 18, coreHopEvery 4, attackEvery 7,5, laser.sweepDegPerS 18).

## v23 · 2026-11-26

- Capitali fuori posto (Roma in mare): conversione lat/lon, texture, confini e Leaflet erano già allineati; era l'etichetta. Tutta l'etichetta era centrata sopra il punto (`translate(-50%, -120%)`) e il pallino, a sinistra del nome, finiva mezza etichetta più a ovest e una riga più su (25–50 px, 0,6–1,3°). Ora il pallino è un elemento ancorato al punto esatto e il nome sta alla sua destra.
- Città del Vaticano non compare più: coincideva con Roma e ne nascondeva l'etichetta.

## v22 · 2026-11-26

Correzioni sulla v21 (`1518c38`).

- Colpi che attraversavano i nemici: il Singolo, l'arma di partenza, aveva `pierce: 2` e ogni suo colpo proseguiva oltre il primo nemico. Ora nessuna arma perfora; il testo dello shop è aggiornato.
- Detriti e nave tesoro si possono colpire appena se ne vede un pezzo (prima serviva il centro dentro lo schermo e i colpi passavano su quelli al bordo).
- Il boss ancora in ingresso ferma i colpi senza subire danno, invece di farsi attraversare.
- Capitali e confini fuori posto dopo una partita: in Difesa la Terra gira e all'uscita la rotazione restava. Ora torna allineata (giro più corto) a confini, capitali, satelliti e mappa.
- Nomi in italiano per Città del Vaticano e Lubiana.

## v21 · 2026-11-26

Correzioni sulla v20 (`07b5b31`).

- Vista globo iniziale e pulsante Globale: la Terra entra tutta nell'inquadratura (distanza calcolata dal FOV più stretto e dal rapporto d'aspetto, con un piccolo margine sull'atmosfera) ed è centrata sull'Italia (42°N, 12,5°E). `setView` di Leaflet resta allineato alla camera.
- I colpi si fermano al primo nemico toccato, salvo pierce; ogni proiettile danneggia ogni nemico al massimo una volta (id tenuti sul colpo). Si prende l'impatto più vicino sul segmento percorso. Boss e navi tesoro usano il raggio visibile (anelli compresi).
- Su telefono, con una scheda `.et-card` aperta, il bersaglio è centrato nell'area libera: sopra la scheda in portrait, accanto in landscape, con `camera.setViewOffset` misurato sulla card. L'offset si aggiorna al ridimensionamento e si toglie quando la scheda si chiude.


## v20 · 2026-11-25

Applicate tutte le voci dell'audit su v19 (`eae3f25`), con i numeri di Math_Calc e le note di QA_Docs e UI_UX.

### Bug
- Superficie: la mappa Leaflet nasce già con `setView`, niente più errori «Set map center and zoom first».
- Niente più perdite di memoria GPU (scintille, `retry`, mirino, anello lunare, onda d'urto).
- Ricerca: l'esplosione non colpisce di nuovo il nemico colpito in pieno (niente doppio danno).
- Il cono della torretta resta scritto mentre la si trascina.
- I colpi perforanti non saltano più il secondo nemico; collisioni sul segmento percorso (il Mitra non attraversa i bersagli).
- La Rosa rispetta la sua gittata.
- Gelo: lo scudo della Terra resta visibile e attivo.
- Storico e record si salvano già quando la Terra esplode, anche con la memoria del browser piena o bloccata.
- Pausa automatica quando la scheda passa in background; densità dei pixel aggiornata al cambio di schermo.
- `dispose()` completo e un solo raycast per movimento del dito.

### Prestazioni
- CSS estratto dal bundle (circa 65 KB in meno nel JS, niente più doppio `<style>`).
- In Difesa niente propagazione SGP4, orbite, mappa ed etichette a ogni frame; Sole e Luna 1 volta al secondo.
- Geometrie e materiali condivisi per scintille, proiettili, colpi ostili e nemici; archi di avanzamento senza ricreare geometrie.
- Sfere di Luna, nubi e atmosfera più leggere sui telefoni.

### Bilanciamento
- Numeri nuovi per cannone, testate, torrette, bonus e nave tesoro (vedi `defense-balance.ts`).
- Livello massimo 12, crescita del costo per livello 1,22, fino a 10 torrette.
- Mitra: la cadenza non si perde più per l'arrotondamento al frame.
- Boss: raggio massimo 0,75, sempre fuori dall'orbita della Luna, avvicinamento uguale in verticale e in orizzontale, colpi che smettono di crescere dall'ondata 10.
- Col Gelo torrette e missili continuano a sparare.

### Interfaccia
- Tutorial di 3 passi al primo avvio con «Non mostrare più».
- Pulsante Pausa con Riprendi ed Esci dalla partita.
- HUD con etichette chiare (O1, 100 HP, 0 pt, Rec), icone distinte nello shop, Cadenza in percentuale.
- Guida della Difesa in 4 punti numerati, leggibile anche in orizzontale.
- Focus visibile, dialoghi modali con focus intrappolato, controlli nascosti non raggiungibili col Tab, schede dello shop con frecce.
- Tap target da 44 px, testi minimi da 12 px, dock 3×2 sui telefoni stretti, safe area anche ai lati.
- Etichette del globo più leggibili e senza sovrapposizioni con la riga dati e il pulsante Difendi.
- Moto ridotto rispettato anche da scossa della camera e lampo dell'esplosione.

### Repository e PWA
- Rimossi i bundle `app-v4.js` … `app-v19.js` e la cartella di anteprima `docs/__grok`.
- `npm run build:docs` (script `scripts/build-docs.mjs`) al posto del vecchio `css.py`.
- `eslint` ignora `docs/`; puliti gli avvisi in `src/`.
- Service worker: icone in cache, avvio offline anche con parametri nell'indirizzo, HTML e CSS dalla rete prima,
  texture e dati esterni in una cache persistente `earth-assets-v1`, ricarica automatica dopo un aggiornamento.
- Manifest con `id`, `scope` e icona `maskable`; `apple-touch-icon` e descrizione in `index.html`.
- Font di sistema al posto di Barlow / IBM Plex Mono, mai caricati nella build statica.
