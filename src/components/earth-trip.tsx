import { useEffect, useLayoutEffect, useCallback, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type RefObject } from "react";
import { Axis3d, ChevronDown, Clock, Compass, EyeOff, Gauge, Globe2, Map, Minimize2, Moon, Radio, Satellite, SlidersHorizontal, Trophy, Volume2, VolumeX, X } from "lucide-react";
import { ArcadeLeaderboard, type PendingScore } from "@/components/arcade-leaderboard";
import { isHighScore } from "@/earth/arcade-lb";
import "@/styles/arcade-lb.css";
import { loadFlags, saveFlag, type EarthApi, type Flags, type Telemetry } from "@/earth/types";
import { ACRONYMS, isSunSync, satInfo } from "@/earth/sat-info";
import { BALANCE } from "@/earth/defense-balance";
import { SolarView, type FarSat } from "@/components/solar-view";
import { AUTO_HIDE_MS, shouldAutoHideChrome } from "@/earth/v34-nav";
import type { MissionFilter, SolarScale } from "@/earth/solar";

const EMPTY: Telemetry = {
  altKm: null,
  lat: null,
  lon: null,
  body: "earth",
  subsolarLat: 0,
  subsolarLon: 0,
  moonDistKm: 0,
  fps: 0,
  tle: "cache",
  surfaceAlpha: 0,
  surfaceLock: false,
  follow: false,
  view: "globe",
  selection: null,
};

const GROUP_LABEL = {
  station: "Stazione",
  nav: "Navigazione",
  science: "Scienza",
  starlink: "Starlink",
} as const;

export function EarthTrip() {
  const stageRef = useRef<HTMLDivElement>(null);
  const apiRef = useRef<EarthApi | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tel, setTel] = useState<Telemetry>(EMPTY);
  const [flags, setFlags] = useState<Flags>(loadFlags);
  const flagsRef = useRef<Flags>(flags);
  flagsRef.current = flags;
  const [hours, setHours] = useState(0);
  const [panel, setPanel] = useState(false);
  const [section, setSection] = useState<"visual" | "sats" | "moon" | null>("visual");
  const [mounted, setMounted] = useState(false);
  const [utc, setUtc] = useState("--:--:--");
  const [local, setLocal] = useState("--:--:--");
  const [defenseActive, setDefenseActive] = useState(false);
  // Barra Astro (v30): scala della vista, filtro missioni e scala delle distanze nel Sistema solare.
  const [viewScale, setViewScale] = useState<"earth" | "solar">("earth");
  const [missions, setMissions] = useState<MissionFilter>("all");
  const [distScale, setDistScale] = useState<SolarScale>("log");
  const [solarDate, setSolarDate] = useState(() => new Date());
  const [satSummary, setSatSummary] = useState<{ near: number; far: FarSat[] }>({ near: 0, far: [] });
  const [tutorial, setTutorial] = useState(false);
  const overRef = useRef<HTMLDivElement>(null);
  const [gameOver, setGameOver] = useState<{
    score: number;
    wave: number;
    highscore: number;
    lastScore?: number | null;
    lastWave?: number | null;
  } | null>(null);
  const [lbOpen, setLbOpen] = useState(false);
  const [lbPending, setLbPending] = useState<PendingScore | null>(null);
  // v35 · il link #lb=... apre il tabellone (vista «Condiviso») senza toccare i record locali.
  const openLbFromLink = useCallback(() => setLbOpen(true), []);
  // v34 · Interfaccia immersiva: auto-hide comandi dopo 3,5 s, icone angolo espandibili, modalità immersiva.
  const [chromeHidden, setChromeHidden] = useState(false);
  const [immersive, setImmersive] = useState(false);
  const [cornerOpen, setCornerOpen] = useState<"live" | "clock" | "coords" | "tel" | null>(null);
  const [defAiming, setDefAiming] = useState(false);
  const lastActiveRef = useRef(Date.now());
  const pointerInChromeRef = useRef(false);
  const immersiveTapRef = useRef<{ x: number; y: number; id: number; multi: boolean } | null>(null);
  const swipeHandleRef = useRef<{ y: number; id: number } | null>(null);
  const [defenseState, setDefenseState] = useState<HudState>({
    wave: 1,
    earthHP: 100,
    exp: 0,
    score: 0,
    lunarEnergy: 0,
    highscore: 0,
    phase: "play",
    flash: 0,
    veil: 0,
    zoom: 0.3,
    shield: 0,
    freezeLeft: 0,
    shop: false,
    guide: false,
  });

  useEffect(() => {
    if (!defenseActive) return;
    const stage = stageRef.current;
    // Porta il focus sulla scena, così Invio non attiva più Esci. Non togliere il focus
    // dalla guida, dallo shop, dalla pausa, dal pannello o dal chip di piazzamento.
    const steal = () => {
      if (!stage) return;
      const ae = document.activeElement as HTMLElement | null;
      if (ae?.closest(".et-modal, .et-tpanel, .et-place-chip, .et-place-bar, .et-over, .et-shop")) return;
      if (ae === stage) return;
      stage.focus({ preventScroll: true });
    };
    steal();
    const idFocus = requestAnimationFrame(steal);
    return () => cancelAnimationFrame(idFocus);
  }, [defenseActive, defenseState.guide, defenseState.shop, defenseState.paused, defenseState.turretPanel]);

  // T lancia il siluro (solo se il boss è fuori gittata: il comando è nell'HUD solo allora).
  useEffect(() => {
    if (!defenseActive) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.key !== "t" && e.key !== "T") || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      const st = apiRef.current?.getDefenseState?.();
      if (!st?.torpedo?.ready || st.shop || st.guide || st.placing) return;
      e.preventDefault();
      apiRef.current?.buyDefenseUpgrade("torpedo");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [defenseActive]);

  // Invio conferma solo una posizione già fissata e valida; non deve mai attivare Esci.
  useEffect(() => {
    if (!defenseActive) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Enter") return;
      const st = apiRef.current?.getDefenseState?.();
      const onToggle = (e.target as HTMLElement | null)?.closest?.(".et-def-toggle");
      const lockedOk = Boolean(st?.placing && st.placeLocked && st.placeValid !== false && !st.guide);
      if (lockedOk) {
        e.preventDefault();
        e.stopPropagation();
        apiRef.current?.buyDefenseUpgrade("place-ok");
        return;
      }
      if (onToggle) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [defenseActive]);

  useEffect(() => {
    if (!defenseActive) return;
    const id = setInterval(() => {
      const s = apiRef.current?.getDefenseState?.();
      if (!s) return;
      setDefenseState(s);
      if (s.phase === "idle") {
        if (s.finale) {
          setGameOver(s.finale);
          if (isHighScore(s.finale.score)) {
            setLbPending({ score: s.finale.score, wave: s.finale.wave });
            setLbOpen(true);
          }
        }
        setDefenseActive(false);
      }
    }, 80);
    return () => clearInterval(id);
  }, [defenseActive]);


  useEffect(() => {
    setMounted(true);
    setTutorial(!tutorialHidden());
  }, []);

  useFocusTrap(overRef, Boolean(gameOver) && !lbOpen, () => setGameOver(null));

  useEffect(() => {
    if (!mounted) return;
    const tick = () => {
      const date = new Date(Date.now() + hours * 3_600_000);
      setUtc(
        new Intl.DateTimeFormat("en-GB", {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          timeZone: "UTC",
          hourCycle: "h23",
        }).format(date),
      );
      setLocal(
        new Intl.DateTimeFormat("it-IT", {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          hourCycle: "h23",
        }).format(date),
      );
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [mounted, hours]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    let dead = false;
    let dispose = () => {};
    void import("@/earth/engine").then(({ mountEarth }) => {
      if (dead || !stageRef.current) return;
      const api = mountEarth(stageRef.current, {
        onTelemetry: setTel,
        onReady: () => setReady(true),
        onError: (message) => setError(message),
      });
      apiRef.current = api;
      api.setFlags(flagsRef.current);
      dispose = () => api.dispose();
    });
    return () => {
      dead = true;
      dispose();
      apiRef.current = null;
    };
  }, []);

  useEffect(() => {
    apiRef.current?.setFlags(flags);
  }, [flags]);

  useEffect(() => {
    apiRef.current?.setTimeOffsetHours(hours);
  }, [hours]);

  // Astro spento o «Difendi la Terra»: si torna alla vista Terra e ai valori di partenza della barra.
  const astroBar = flags.astro && !defenseActive;
  useEffect(() => {
    if (flags.astro) return;
    setViewScale("earth");
    setMissions("all");
    setDistScale("log");
  }, [flags.astro]);
  useEffect(() => {
    if (defenseActive) setViewScale("earth");
  }, [defenseActive]);
  // v32 · la vista Sistema solare resta montata durante il volo di ritorno alla Terra (solarExit);
  // il globo si nasconde (e smette di disegnare) solo quando la scena lo copre del tutto (solarCover).
  const [solarExit, setSolarExit] = useState(false);
  const [solarCover, setSolarCover] = useState(false);
  const solar = astroBar && (viewScale === "solar" || solarExit);
  const solarHide = solar && solarCover;
  // v31 · il Pannello a riquadro (desktop e finestre da 600 px) non scende mai sopra barra Astro e dock:
  // l'altezza massima arriva fino al primo dei due, così nessun pulsante resta coperto.
  const sheetRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const sheet = sheetRef.current;
    if (!sheet) return;
    const fit = () => {
      sheet.style.maxHeight = "";
      if (!panel) return;
      const r = sheet.getBoundingClientRect();
      if (r.width >= window.innerWidth - 4) return; // foglio del telefono: ha la sua altezza
      const tops = [".et-astrobar", ".et-dock"]
        .map((q) => document.querySelector(q)?.getBoundingClientRect())
        .filter((b): b is DOMRect => !!b && b.width > 1 && b.top > r.top && b.left < r.right && b.right > r.left)
        .map((b) => b.top);
      if (!tops.length) return;
      const room = Math.floor(Math.min(...tops) - 8 - r.top);
      if (room < r.height + 1) sheet.style.maxHeight = `${Math.max(140, room)}px`;
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [panel, astroBar, solar]);
  useEffect(() => {
    const api = apiRef.current;
    if (!api) return;
    api.setSolar(solarHide);
    api.setMissionFilter(flags.astro && !defenseActive ? missions : null);
  }, [ready, solarHide, missions, flags.astro, defenseActive]);
  useEffect(() => {
    if (!solar) setSolarCover(false);
  }, [solar]);
  useEffect(() => {
    if (!solar) return;
    const tick = () => {
      setSolarDate(new Date(Date.now() + hours * 3_600_000));
      const sum = apiRef.current?.satSummary();
      if (sum) setSatSummary((o) => (o.near === sum.near && o.far.length === sum.far.length ? o : sum));
    };
    tick();
    const id = window.setInterval(tick, 20_000);
    return () => window.clearInterval(id);
  }, [solar, hours, ready]);
  function pickScale(next: "earth" | "solar") {
    if (next === viewScale) return;
    if (next === "solar") {
      if (tel.surfaceLock) apiRef.current?.exitSurface();
      setMissions("solar");
      setSolarExit(false);
      // la scena parte dalla stessa ora del globo (rotazione della Terra identica nella transizione)
      setSolarDate(new Date(Date.now() + hours * 3_600_000));
    } else {
      setMissions("all");
      // v32: volo di ritorno verso la Terra, poi dissolvenza sul globo (SolarView chiama onLeft).
      setSolarExit(true);
    }
    setViewScale(next);
  }

  // Dal Sistema solare i pulsanti del dock (ISS, Luna, Globale, Superficie) riportano alla vista Terra corrispondente.
  function leaveSolar() {
    if (viewScale !== "solar" && !solarExit) return;
    setMissions("all");
    setSolarExit(false);
    setViewScale("earth");
  }

  // v34 · Auto-hide comandi dopo 3,5 s di inattività; le schede aperte dall'utente non si chiudono mai a tempo.
  useEffect(() => {
    const wake = () => {
      lastActiveRef.current = Date.now();
      setChromeHidden(false);
    };
    let lastMove = 0;
    const onMove = (ev: PointerEvent) => {
      const target = ev.target as Element | null;
      pointerInChromeRef.current = Boolean(target?.closest?.(".et-dock, .et-astrobar, .et-def-cluster, .et-sol-nav, .et-sol-zoom, .et-sol-col, .et-corners, .et-sheet"));
      const now = Date.now();
      if (now - lastMove < 220) return;
      lastMove = now;
      lastActiveRef.current = now;
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        if (immersive) {
          setImmersive(false);
          wake();
          return;
        }
        if (cornerOpen) {
          setCornerOpen(null);
          return;
        }
      }
      wake();
    };
    const onDown = (ev: PointerEvent) => {
      const target = ev.target as Element | null;
      if (cornerOpen && !target?.closest?.(".et-corners")) setCornerOpen(null);
      if (immersive) {
        if (target?.closest?.(".et-imm-exit")) return;
        if (immersiveTapRef.current) {
          immersiveTapRef.current.multi = true;
        } else {
          immersiveTapRef.current = { x: ev.clientX, y: ev.clientY, id: ev.pointerId, multi: false };
        }
        return;
      }
      wake();
    };
    const onUp = (ev: PointerEvent) => {
      if (!immersive) return;
      const tap = immersiveTapRef.current;
      if (!tap) return;
      if (tap.id === ev.pointerId) {
        immersiveTapRef.current = null;
        if (!tap.multi && Math.hypot(ev.clientX - tap.x, ev.clientY - tap.y) < 8) {
          setImmersive(false);
          wake();
        }
      }
    };
    const onCancel = () => {
      immersiveTapRef.current = null;
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("pointerup", onUp, true);
    window.addEventListener("pointercancel", onCancel, true);
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("wheel", wake, { passive: true });
    window.addEventListener("keydown", onKey);
    window.addEventListener("focusin", wake);
    const id = window.setInterval(() => {
      const hide = shouldAutoHideChrome({
        idleMs: Date.now() - lastActiveRef.current,
        defenseActive,
        panelOpen: panel,
        modalOpen: tutorial || lbOpen || Boolean(gameOver),
        immersive,
        cornerExpanded: cornerOpen !== null,
        pointerInsideChrome: pointerInChromeRef.current,
      });
      setChromeHidden(hide);
    }, 350);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("pointercancel", onCancel, true);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("wheel", wake);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("focusin", wake);
    };
  }, [defenseActive, panel, tutorial, lbOpen, gameOver, immersive, cornerOpen]);

  // v34 · In Difesa mobile, attenua gli extra HUD durante il movimento di mira.
  useEffect(() => {
    if (!defenseActive) {
      setDefAiming(false);
      return;
    }
    let timer = 0;
    const onAim = (ev: PointerEvent) => {
      const target = ev.target as Element | null;
      if (target?.closest?.(".et-def-hud, .et-modal, .et-tpanel, .et-zoom")) return;
      setDefAiming(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setDefAiming(false), 650);
    };
    window.addEventListener("pointermove", onAim, { passive: true });
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pointermove", onAim);
    };
  }, [defenseActive]);

  function toggle<K extends keyof Flags>(key: K) {
    // Solo chi tocca un interruttore salva le preferenze: gli altri seguono i default della versione.
    const next = { ...flagsRef.current, [key]: !flagsRef.current[key] };
    flagsRef.current = next;
    saveFlag(key, next[key]);
    setFlags(next);
  }

  const placeBad = Boolean(defenseActive && defenseState.placing && defenseState.placeValid === false);
  // Posizione non valida: cursore «vietato» sulla scena (impostato sul canvas, che ha il suo stile).
  useEffect(() => {
    const c = stageRef.current?.querySelector("canvas");
    if (c) c.style.cursor = placeBad ? "not-allowed" : "";
  }, [placeBad]);
  const sim = hours !== 0;
  const sel = tel.selection;

  return (
    <main className={["et-root", solar ? "is-solar" : "", solarHide ? "is-solar-cover" : "", astroBar ? "has-astrobar" : "", defenseActive ? "is-defense" : "", defenseState.shop ? "is-shop" : "", placeBad ? "is-place-bad" : "", defenseActive && defenseState.turretPanel ? "is-tpanel" : "", chromeHidden && !immersive ? "is-chrome-hidden" : "", immersive ? "is-immersive" : ""].filter(Boolean).join(" ")} data-chrome-hidden={chromeHidden ? "1" : "0"} data-immersive={immersive ? "1" : "0"} data-auto-hide-ms={AUTO_HIDE_MS}>
      <div ref={stageRef} className="et-stage" tabIndex={-1} />
      {!ready && !error ? <div className="et-boot">Sincronizzazione effemeridi</div> : null}
      {error ? (
        <p className="et-error" role="alert">
          {error}
        </p>
      ) : null}

      <header className="et-top">
        <div className="et-brand">
          <span className="et-mark" aria-hidden="true" />
          <div>
            <h1>EarthTrip</h1>
            <p className={sim ? "et-status is-sim" : "et-status"}>
              <i />
              {sim ? `Sim ${hours > 0 ? "+" : ""}${hours} h` : "Live"}
              <span className="et-status-tech">
                {" · "}
                {tel.tle === "live" ? "TLE live" : "TLE di bordo"}
                {tel.fps > 0 ? ` · ${tel.fps} fps` : ""}
              </span>
            </p>
          </div>
        </div>
        <div className="et-clock">
          <strong>{utc} UTC</strong>
          <small>{local} locale</small>
        </div>
      </header>

      {!defenseActive && !immersive ? (
        <div className="et-corners" aria-label="Indicatori rapidi">
          <div className={cornerOpen === "live" ? "et-corner is-tl is-open" : "et-corner is-tl"}>
            <div className="et-corner-row">
              <button
                type="button"
                className="et-corner-pill"
                aria-expanded={cornerOpen === "live"}
                aria-label="Stato live e telemetria TLE"
                data-testid="corner-live"
                onClick={() => setCornerOpen((c) => (c === "live" ? null : "live"))}
              >
                <i className={sim ? "et-dot is-sim" : "et-dot"} aria-hidden="true" />
                <Radio aria-hidden="true" />
                <span>{sim ? `Sim ${hours > 0 ? "+" : ""}${hours}h` : "LIVE"}</span>
              </button>
              <button
                type="button"
                className="et-corner-pill et-imm-toggle"
                aria-pressed={immersive}
                aria-label="Modalità immersiva"
                title="Modalità immersiva"
                data-testid="immersive-btn"
                onClick={() => {
                  setPanel(false);
                  setCornerOpen(null);
                  setImmersive((v) => !v);
                }}
              >
                <EyeOff aria-hidden="true" />
                <span className="et-imm-lbl">Immersiva</span>
              </button>
            </div>
            {cornerOpen === "live" ? (
              <div className="et-corner-pop" role="region" aria-label="Dettaglio stato live" data-testid="corner-pop-live">
                <strong>EarthTrip · {sim ? `Simulazione ${hours > 0 ? "+" : ""}${hours} h` : "Tempo reale"}</strong>
                <span>{tel.tle === "live" ? "Effemeridi TLE live" : "Effemeridi TLE di bordo"}{tel.fps > 0 ? ` · ${tel.fps} fps` : ""}</span>
              </div>
            ) : null}
          </div>

          <div className={cornerOpen === "clock" ? "et-corner is-tr is-open" : "et-corner is-tr"}>
            <button
              type="button"
              className="et-corner-pill"
              aria-expanded={cornerOpen === "clock"}
              aria-label="Orario UTC e locale"
              data-testid="corner-clock"
              onClick={() => setCornerOpen((c) => (c === "clock" ? null : "clock"))}
            >
              <Clock aria-hidden="true" />
              <span>{utc.slice(0, 5)} UTC</span>
            </button>
            {cornerOpen === "clock" ? (
              <div className="et-corner-pop" role="region" aria-label="Dettaglio orario" data-testid="corner-pop-clock">
                <strong>{utc} UTC</strong>
                <span>{local} locale</span>
              </div>
            ) : null}
          </div>

          <div className={cornerOpen === "coords" ? "et-corner is-bl is-open" : "et-corner is-bl"}>
            <button
              type="button"
              className="et-corner-pill"
              aria-expanded={cornerOpen === "coords"}
              aria-label="Coordinate e punto subsolare"
              data-testid="corner-coords"
              onClick={() => setCornerOpen((c) => (c === "coords" ? null : "coords"))}
            >
              <Compass aria-hidden="true" />
              <span>{solar ? "Sistema solare" : tel.lat == null || tel.lon == null ? "—" : `${fmtLat(tel.lat)} ${fmtLon(tel.lon)}`}</span>
            </button>
            {cornerOpen === "coords" ? (
              <div className="et-corner-pop" role="region" aria-label="Dettaglio coordinate" data-testid="corner-pop-coords">
                <strong>{solar ? "Vista eliocentrica 3D" : tel.lat == null || tel.lon == null ? "Coordinate non disponibili" : `${fmtLat(tel.lat)} · ${fmtLon(tel.lon)}`}</strong>
                <span>Sole: {fmtLat(tel.subsolarLat)} {fmtLon(tel.subsolarLon)}</span>
              </div>
            ) : null}
          </div>

          <div className={cornerOpen === "tel" ? "et-corner is-br is-open" : "et-corner is-br"}>
            <button
              type="button"
              className="et-corner-pill"
              aria-expanded={cornerOpen === "tel"}
              aria-label="Telemetria quota e corpo"
              data-testid="corner-tel"
              onClick={() => setCornerOpen((c) => (c === "tel" ? null : "tel"))}
            >
              <Gauge aria-hidden="true" />
              <span>{solar ? (distScale === "real" ? "Scala reale" : "Compressa") : tel.altKm == null ? "—" : formatKm(tel.altKm)}</span>
            </button>
            {cornerOpen === "tel" ? (
              <div className="et-corner-pop" role="region" aria-label="Dettaglio telemetria" data-testid="corner-pop-tel">
                <strong>{solar ? "Sistema solare" : tel.body === "moon" ? "Luna" : "Terra"}</strong>
                <span>{solar ? `Distanze: ${distScale === "real" ? "reali" : "compresse"}` : `Quota: ${tel.altKm == null ? "—" : formatKm(tel.altKm)}`}</span>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {immersive && !defenseActive ? (
        <button
          type="button"
          className="et-imm-exit"
          aria-label="Esci da modalità immersiva"
          data-testid="immersive-exit"
          onClick={() => {
            setImmersive(false);
            lastActiveRef.current = Date.now();
            setChromeHidden(false);
          }}
        >
          <Minimize2 aria-hidden="true" />
          <span>Esci</span>
        </button>
      ) : null}

      <div className="et-def-cluster">
        {!defenseActive ? (
          <button
            type="button"
            className="et-lb-toggle"
            aria-label="Tabellone record"
            data-testid="arcade-lb-btn"
            onClick={() => setLbOpen(true)}
          >
            <Trophy aria-hidden="true" />
            <span>Tabellone</span>
          </button>
        ) : null}
        <button
        type="button"
        className={defenseActive ? "et-def-toggle is-on" : "et-def-toggle"}
        aria-label={defenseActive ? "Esci da Difendi la Terra" : "Difendi la Terra"}
        onKeyDown={(e) => {
          if (defenseActive && e.key === "Enter") e.preventDefault();
        }}
        onClick={() => {
          if (defenseActive) {
            apiRef.current?.exitDefense();
            setDefenseActive(false);
            setGameOver(null);
          } else {
            setGameOver(null);
            apiRef.current?.enterDefense();
            setDefenseActive(true);
            stageRef.current?.focus({ preventScroll: true });
          }
        }}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" strokeWidth="1.6"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3" stroke="currentColor" strokeWidth="1.6"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/></svg>
        <span>{defenseActive ? "Esci" : "Difendi la Terra"}</span>
        </button>
      </div>
      {defenseActive && defenseState.phase !== "boom" && defenseState.phase !== "exit" ? (
        <>
          <ZoomRail value={defenseState.zoom ?? 0.11} onChange={(t) => apiRef.current?.setDefenseZoom(t)} />
          <DefenseHud
            state={defenseState}
            api={apiRef}
            aiming={defAiming}
            onRestart={() => {
              apiRef.current?.exitDefense();
              setGameOver(null);
              window.setTimeout(() => {
                apiRef.current?.enterDefense();
                stageRef.current?.focus({ preventScroll: true });
              }, 20);
            }}
            onQuit={() => {
              apiRef.current?.exitDefense();
              setDefenseActive(false);
              setGameOver(null);
            }}
          />
        </>
      ) : null}
      {defenseActive && (defenseState.freezeLeft ?? 0) > 0 ? <div className="et-def-freeze" /> : null}
      {defenseActive && defenseState.flash > 0.02 ? <div className="et-def-flash" style={{ opacity: defenseState.flash }} /> : null}
      {defenseActive && (defenseState.laserFlash ?? 0) > 0.02 ? <div className="et-def-flash is-laser" style={{ opacity: (defenseState.laserFlash ?? 0) * 0.55 }} /> : null}
      {defenseActive && defenseState.bossAlert && !defenseState.shop && !defenseState.guide ? (
        <div className={`et-bossalert is-${defenseState.bossAlert.kind}${defenseState.bossAlert.hot ? " is-hot" : ""}`} role="status" aria-live="assertive">
          {defenseState.bossAlert.text}
        </div>
      ) : null}
      {defenseActive && defenseState.veil > 0.02 ? <div className="et-def-veil" style={{ opacity: defenseState.veil }} /> : null}
      {gameOver ? (
        <div className="et-over" role="dialog" aria-modal="true" aria-label="Game over">
          <div className="et-over-card" ref={overRef}>
            <p>Game over</p>
            <h2>Terra perduta</h2>
            <ul>
              <li>Punteggio <strong>{gameOver.score}</strong></li>
              <li>Ondata <strong>{gameOver.wave}</strong></li>
              <li>Record <strong>{gameOver.highscore}</strong></li>
              {gameOver.lastScore != null ? (
                <li>
                  Ultima prima <strong>{gameOver.lastScore}</strong>
                  {gameOver.lastWave != null ? ` · onda ${gameOver.lastWave}` : ""}
                </li>
              ) : null}
            </ul>
            <div className="et-over-actions">
              <button
                type="button"
                onClick={() => {
                  setGameOver(null);
                  apiRef.current?.enterDefense();
                  setDefenseActive(true);
                  stageRef.current?.focus({ preventScroll: true });
                }}
              >
                Riprova
              </button>
              <button type="button" onClick={() => setLbOpen(true)}>
                Tabellone
              </button>
              <button type="button" onClick={() => setGameOver(null)}>
                Chiudi
              </button>
            </div>
          </div>
        </div>
      ) : null}
      <ArcadeLeaderboard
        open={lbOpen}
        onClose={() => setLbOpen(false)}
        onOpenRequest={openLbFromLink}
        pending={lbPending}
        onSaved={() => setLbPending(null)}
      />
      {tutorial && ready && !defenseActive && !gameOver && !lbOpen ? <Tutorial onClose={() => setTutorial(false)} /> : null}
      {tel.surfaceLock ? (
        <div className="et-surface-bar">
          <p>Superficie · Esri, Maxar, Earthstar Geographics</p>
          <button type="button" className="et-text-btn" onClick={() => apiRef.current?.exitSurface()}>
            Orbita
          </button>
        </div>
      ) : null}

      {solar ? (
        <SolarView
          date={solarDate}
          missions={missions}
          dist={distScale}
          near={satSummary.near}
          far={satSummary.far}
          onEarthView={() => pickScale("earth")}
          phase={solarExit ? "leave" : "enter"}
          globe={() => apiRef.current?.globeCam() ?? null}
          onCover={setSolarCover}
          onLeft={() => setSolarExit(false)}
          onDist={setDistScale}
        />
      ) : null}
      {astroBar ? (
        <div className="et-astrobar" role="group" aria-label="Astro: vista e missioni">
          <Seg
            label="Scala vista"
            value={viewScale}
            onChange={pickScale}
            options={[
              { v: "earth", t: "Terra" },
              { v: "solar", t: "Sistema solare" },
            ]}
          />
          <Seg
            label="Missioni"
            value={missions}
            onChange={setMissions}
            options={[
              { v: "earth", t: "Terra" },
              { v: "solar", t: "Sistema solare" },
              { v: "all", t: "Tutte" },
            ]}
            wide
          />
          <Seg
            label="Distanze"
            value={distScale}
            onChange={setDistScale}
            options={[
              { v: "log", t: "Compressa" },
              { v: "real", t: "Reale" },
            ]}
          />
        </div>
      ) : null}

      <p className="et-meta">
        <span>
          {tel.body === "moon" ? "Luna" : "Terra"}
          {" · "}
          {tel.altKm == null ? "—" : formatKm(tel.altKm)}
        </span>
        <span>
          {tel.lat == null || tel.lon == null ? "—" : `${fmtLat(tel.lat)}  ${fmtLon(tel.lon)}`}
          {" · sole "}
          {fmtLat(tel.subsolarLat)} {fmtLon(tel.subsolarLon)}
        </span>
      </p>

      {sel && !tel.surfaceLock && !solar ? (
        <article className="et-card">
          <header>
            <div>
              <h2>{sel.name}</h2>
              <p>
                {sel.kind === "sat"
                  ? joinDot([
                      sel.mission === "crew" ? "Equipaggio" : sel.mission === "science" ? "Scienza" : GROUP_LABEL[sel.group],
                      sel.group === "nav" ? <Acr key="gnss" k="GNSS" /> : null,
                      sel.agency,
                      regimeNodes(sel.regime),
                      isSunSync(sel.regime, sel.altKm, sel.incDeg) ? <Acr key="sso" k="SSO" /> : null,
                      `NORAD ${sel.norad}`,
                    ])
                  : "Selenografia"}
              </p>
            </div>
            <button
              type="button"
              className="et-icon-btn"
              aria-label="Chiudi scheda"
              onClick={() => apiRef.current?.clearSelection()}
            >
              <X />
            </button>
          </header>
          {sel.kind === "sat" ? (
            <div className="et-stats">
              <div>
                <b>{sel.altKm.toFixed(0)} km</b>
                <p>Quota</p>
              </div>
              <div>
                <b>{Math.round(sel.speed * 3600).toLocaleString("it-IT")}</b>
                <p>km/h</p>
              </div>
              <div>
                <b>{sel.incDeg.toFixed(1)}°</b>
                <p>Inclinazione</p>
              </div>
              <div>
                <b>{sel.periodMin.toFixed(1)}</b>
                <p>min / orbita</p>
              </div>
              <div>
                <b>{fmtLat(sel.lat)}</b>
                <p>Latitudine</p>
              </div>
              <div>
                <b>{fmtLon(sel.lon)}</b>
                <p>Longitudine</p>
              </div>
            </div>
          ) : (
            <p className="et-blurb">
              {sel.blurb} {fmtLat(sel.lat)} {fmtLon(sel.lon)}.
            </p>
          )}
          {sel.kind === "sat" ? <SatFacts sel={sel} /> : null}
          <div className="et-card-actions">
            <button type="button" className="et-text-btn is-on" onClick={() => apiRef.current?.focusSelection()}>
              Inquadra
            </button>
          </div>
        </article>
      ) : null}

      {!defenseActive && !immersive && !panel ? (
        <button
          type="button"
          className="et-sheet-handle"
          aria-label="Apri pannello controlli (o scorri verso l'alto)"
          data-testid="sheet-handle"
          onClick={() => setPanel(true)}
          onPointerDown={(e) => {
            swipeHandleRef.current = { y: e.clientY, id: e.pointerId };
          }}
          onPointerUp={(e) => {
            const s = swipeHandleRef.current;
            swipeHandleRef.current = null;
            if (s && s.id === e.pointerId && s.y - e.clientY > 24) setPanel(true);
          }}
          onPointerCancel={() => {
            swipeHandleRef.current = null;
          }}
        >
          <i aria-hidden="true" />
        </button>
      ) : null}

      <nav className="et-dock" aria-label="Navigazione missione" inert={defenseActive || immersive || undefined}>
        <button type="button" className={tel.view === "iss" ? "et-btn is-on" : "et-btn"} aria-pressed={tel.view === "iss"} onClick={() => { leaveSolar(); apiRef.current?.goIss(); }}>
          <Satellite />
          ISS
        </button>
        <button type="button" className={tel.view === "moon" ? "et-btn is-on" : "et-btn"} aria-pressed={tel.view === "moon"} onClick={() => { leaveSolar(); apiRef.current?.goMoon(); }}>
          <Moon />
          Luna
        </button>
        <button type="button" className={tel.view === "globe" ? "et-btn is-on" : "et-btn"} aria-pressed={tel.view === "globe"} onClick={() => { leaveSolar(); apiRef.current?.goGlobal(); }}>
          <Globe2 />
          Globale
        </button>
        <button
          type="button"
          className={tel.view === "surface" ? "et-btn is-on" : "et-btn"}
          aria-pressed={tel.view === "surface"}
          onClick={() => { leaveSolar(); apiRef.current?.goSurface(); }}
        >
          <Map />
          Superficie
        </button>
        <button type="button" className={flags.astro ? "et-btn is-on" : "et-btn"} aria-pressed={flags.astro} onClick={() => toggle("astro")}>
          <Axis3d />
          Astro
        </button>
        <button
          type="button"
          className={panel ? "et-btn is-on" : "et-btn"}
          aria-expanded={panel}
          onClick={() => setPanel((v) => !v)}
        >
          <SlidersHorizontal />
          Pannello
        </button>
      </nav>

      <aside ref={sheetRef} className={panel ? "et-sheet is-open" : "et-sheet"} aria-label="Controlli" inert={!panel || defenseActive || undefined}>
        <div className="et-grip" />
        <header>
          <h2>Controlli</h2>
          <button type="button" className="et-icon-btn" aria-label="Chiudi pannello" onClick={() => setPanel(false)}>
            <X />
          </button>
        </header>
        <nav className="et-tabs" role="tablist" aria-label="Sezioni">
          {(
            [
              ["visual", "Terra"],
              ["sats", "Satelliti"],
              ["moon", "Luna"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={section === id}
              className={section === id ? "et-tab is-on" : "et-tab"}
              onClick={() => setSection(id)}
            >
              {label}
            </button>
          ))}
        </nav>
        <Accordion title="Vista Terra" open={section === "visual"} onToggle={() => setSection((s) => (s === "visual" ? null : "visual"))}>
          <div className="et-grid2">
            <Switch label="Confini" on={flags.borders} onClick={() => toggle("borders")} />
            <Switch label="Capitali" on={flags.capitals} onClick={() => toggle("capitals")} />
            <Switch label="Atmosfera" on={flags.atmosphere} onClick={() => toggle("atmosphere")} />
            <Switch label="Nubi" on={flags.clouds} onClick={() => toggle("clouds")} />
            <Switch label="Luci notturne" on={flags.nightLights} onClick={() => toggle("nightLights")} />
            <Switch label="Visione astronomica" on={flags.astro} onClick={() => toggle("astro")} />
          </div>
          <label className="et-slider">
            <p>Offset temporale {hours > 0 ? `+${hours}` : hours} h</p>
            <input
              type="range"
              min={-72}
              max={72}
              step={1}
              value={hours}
              aria-label="Offset temporale in ore"
              suppressHydrationWarning
              onChange={(e) => setHours(Number(e.target.value))}
            />
          </label>
          <div className="et-card-actions">
            <button type="button" className="et-text-btn" onClick={() => setHours(0)}>
              Adesso
            </button>
          </div>
        </Accordion>
        <Accordion title="Satelliti" open={section === "sats"} onToggle={() => setSection((s) => (s === "sats" ? null : "sats"))}>
          <Switch label="Satelliti" on={flags.satellites} onClick={() => toggle("satellites")} />
          <div className={flags.satellites ? undefined : "et-dim"}>
            <Band
              label={<Acr k="LEO" />}
              hint="Sotto 2.000 km"
              on={flags.leo}
              traces={flags.leoOrbits}
              onToggle={() => toggle("leo")}
              onTraces={() => toggle("leoOrbits")}
            />
            <Band
              label={<Acr k="MEO" />}
              hint="2.000 – 35.786 km"
              on={flags.meo}
              traces={flags.meoOrbits}
              onToggle={() => toggle("meo")}
              onTraces={() => toggle("meoOrbits")}
            />
            <Band
              label={<><Acr k="GEO" /> / <Acr k="HEO" /></>}
              hint="Oltre 35.786 km"
              on={flags.geo}
              traces={flags.geoOrbits}
              onToggle={() => toggle("geo")}
              onTraces={() => toggle("geoOrbits")}
            />
            <Switch label="Tutte le tracce della fascia" on={flags.allOrbits} onClick={() => toggle("allOrbits")} />
          </div>
          <div className="et-legend">
            <span>
              <i className="crew" /> Equipaggio
            </span>
            <span>
              <i className="science" /> Scienza
            </span>
            <span>
              <i className="nav" /> <Acr k="MEO" />
            </span>
            <span>
              <i className="geo" /> <Acr k="GEO" />
            </span>
          </div>
          <dl className="et-acr-legend" aria-label="Sigle delle orbite">
            {(["LEO", "MEO", "GEO", "HEO", "SSO", "GNSS"] as const).map((k) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{ACRONYMS[k]}</dd>
              </div>
            ))}
          </dl>
        </Accordion>
        <Accordion title="Dettagli Luna" open={section === "moon"} onToggle={() => setSection((s) => (s === "moon" ? null : "moon"))}>
          <Switch label="Mari principali" on={flags.moonLabels} onClick={() => toggle("moonLabels")} />
          <Switch label="Crateri e Apollo" on={flags.moonSites} onClick={() => toggle("moonSites")} />
          <Switch label="Distanza lunare reale" on={flags.trueMoon} onClick={() => toggle("trueMoon")} />
          <p className="et-note">
            Da lontano un filo chiaro segna il disco della Luna. Astro aggiunge asse, equatore e rotazione.
            {tel.moonDistKm > 0 ? ` Luna ${Math.round(tel.moonDistKm).toLocaleString("it-IT")} km.` : ""}
          </p>
        </Accordion>
      </aside>
    </main>
  );
}

function Accordion({
  open,
  children,
}: {
  title?: string;
  open: boolean;
  onToggle?: () => void;
  children: ReactNode;
}) {
  return open ? (
    <section className="et-acc-body" role="tabpanel">
      {children}
    </section>
  ) : null;
}

function Band({
  label,
  hint,
  on,
  traces,
  onToggle,
  onTraces,
}: {
  label: ReactNode;
  hint: string;
  on: boolean;
  traces: boolean;
  onToggle: () => void;
  onTraces: () => void;
}) {
  return (
    <div className="et-band">
      <div>
        <strong>{label}</strong>
        <p>{hint}</p>
      </div>
      <div className="et-band-actions">
        <button type="button" className={on ? "et-chip is-on" : "et-chip"} aria-pressed={on} onClick={onToggle}>
          Punti
        </button>
        <button type="button" className={traces ? "et-chip is-on" : "et-chip"} aria-pressed={traces} onClick={onTraces}>
          Tracce
        </button>
      </div>
    </div>
  );
}

function regimeNodes(r: "leo" | "meo" | "geo"): ReactNode {
  if (r === "geo") return <span key="geo"><Acr k="GEO" /> / <Acr k="HEO" /></span>;
  return <Acr key={r} k={r === "leo" ? "LEO" : "MEO"} />;
}

function joinDot(parts: ReactNode[]): ReactNode[] {
  const out: ReactNode[] = [];
  parts.filter(Boolean).forEach((p, i) => {
    if (i > 0) out.push(" · ");
    out.push(p);
  });
  return out;
}

/** Sigla con spiegazione: al passaggio del mouse, alla tastiera o con un tocco (si chiude con un secondo tocco, Esc o toccando altrove). */
function Acr({ k }: { k: keyof typeof ACRONYMS }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number } | null>(null);
  const ref = useRef<HTMLButtonElement>(null);
  const show = () => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const left = Math.max(8, Math.min(window.innerWidth - 268, r.left));
    setPos(r.top > window.innerHeight / 2 ? { left, bottom: window.innerHeight - r.top + 6 } : { left, top: r.bottom + 6 });
    setOpen(true);
  };
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: globalThis.KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    window.addEventListener("scroll", () => setOpen(false), { once: true, capture: true });
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  return (
    <>
      <button
        ref={ref}
        type="button"
        className="et-acr"
        aria-expanded={open}
        aria-label={`${k}: ${ACRONYMS[k]}`}
        onClick={() => (open ? setOpen(false) : show())}
        onPointerEnter={(e) => e.pointerType === "mouse" && show()}
        onPointerLeave={(e) => e.pointerType === "mouse" && setOpen(false)}
        onFocus={() => ref.current?.matches(":focus-visible") && show()}
        onBlur={() => setOpen(false)}
      >
        {k}
      </button>
      {open && pos ? (
        <span role="tooltip" className="et-acr-tip" style={pos}>
          <b>{k}</b> {ACRONYMS[k]}
        </span>
      ) : null}
    </>
  );
}

type SatSel = Extract<NonNullable<Telemetry["selection"]>, { kind: "sat" }>;

/** Curiosità sul satellite scelto: a cosa serve, missione, operatore, lancio (solo se noti). */
function SatFacts({ sel }: { sel: SatSel }) {
  const info = satInfo(sel.name, sel.norad, sel.group, sel.regime);
  return (
    <dl className="et-facts" aria-label="Curiosità">
      <div>
        <dt>A cosa serve</dt>
        <dd>{info.purpose}</dd>
      </div>
      {info.mission ? (
        <div>
          <dt>Missione</dt>
          <dd>{info.mission}</dd>
        </div>
      ) : null}
      {info.operator || info.year ? (
        <div>
          <dt>{info.operator ? "Operatore" : "Lancio"}</dt>
          <dd>
            {info.operator ?? info.year}
            {info.operator && info.year ? ` · lancio ${info.year}` : ""}
          </dd>
        </div>
      ) : null}
    </dl>
  );
}

function Seg<T extends string>({ label, value, onChange, options, wide }: { label: string; value: T; onChange: (v: T) => void; options: { v: T; t: string }[]; wide?: boolean }) {
  return (
    <div className={wide ? "et-grp is-wide" : "et-grp"} role="group" aria-label={label}>
      <small>{label}</small>
      <div className="et-seg">
        {options.map((o) => (
          <button key={o.v} type="button" className={value === o.v ? "is-on" : ""} aria-pressed={value === o.v} onClick={() => onChange(o.v)}>
            {o.t}
          </button>
        ))}
      </div>
    </div>
  );
}

function Switch({ label, on, onClick }: { label: string; on: boolean; onClick: () => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} className={on ? "et-switch is-on" : "et-switch"} onClick={onClick}>
      <span>{label}</span>
      <span />
    </button>
  );
}

function formatKm(km: number) {
  const abs = Math.abs(km);
  if (abs >= 10000) return `${Math.round(km).toLocaleString("it-IT")} km`;
  if (abs >= 100) return `${km.toFixed(0)} km`;
  return `${km.toFixed(1)} km`;
}

function fmtLat(lat: number) {
  return `${Math.abs(lat).toFixed(1)}°${lat >= 0 ? "N" : "S"}`;
}

function fmtLon(lon: number) {
  let x = lon;
  if (x > 180) x -= 360;
  if (x < -180) x += 360;
  return `${Math.abs(x).toFixed(1)}°${x >= 0 ? "E" : "W"}`;
}

function IconSingle() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 19 V7" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M8.5 10.5 12 6l3.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
    </svg>
  );
}
function IconBurst() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M7 18V11M12 18V8M17 18V11" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M7 11 7 8M12 8V5M17 11V8" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}
function IconFan() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 19 12 12" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M12 12 6.5 6M12 12 12 5.5M12 12 17.5 6" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}
function IconHoming() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 18c2.4-2.2 3.6-4.1 3.6-6.1A3.6 3.6 0 0 0 12 8.3 3.6 3.6 0 0 0 8.4 11.9c0 2 1.2 3.9 3.6 6.1Z" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M4.5 9.5a8 8 0 0 1 15 0" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M7 7.2a5.2 5.2 0 0 1 10 0" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}
function IconTurret() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="5" y="13" width="10" height="5" rx="1" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M13 15.5h5.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M16 6v3M16 4.2h.01" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M16 3v1.2M14.2 6.2h3.6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}
function IconLunar() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="3.1" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.2 5.2l1.6 1.6M17.2 17.2l1.6 1.6M18.8 5.2l-1.6 1.6M6.8 17.2l-1.6 1.6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

function IconShield() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 3.5 18.5 6v5.2c0 3.6-2.4 6.4-6.5 8.3-4.1-1.9-6.5-4.7-6.5-8.3V6L12 3.5Z" fill="none" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}
function IconFreeze() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 3v18M5.2 6.8l13.6 10.4M18.8 6.8 5.2 17.2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}
function IconCluster() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="2.2" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="7" cy="8" r="1.3" fill="currentColor" />
      <circle cx="17" cy="8.5" r="1.3" fill="currentColor" />
      <circle cx="8" cy="16" r="1.3" fill="currentColor" />
      <circle cx="16" cy="15.5" r="1.3" fill="currentColor" />
    </svg>
  );
}

function IconRocket() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M14 4.5c2.2 1.2 3.8 3.4 4.2 6.2l-3.4 3.4-4.2-4.2 3.4-5.4Z" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M10.6 9.9 6 14.5l3.5 3.5 4.6-4.6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M7.2 16.8 4.8 19.2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}
function IconBomb() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="11" cy="13" r="5.2" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M15 9.2 18.2 6M18.2 6l1.6 2.2M18.2 6l-2.4-.4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function IconMitra() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 8h9M4 12h13M4 16h9" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeDasharray="2 2.2" />
      <circle cx="19" cy="12" r="1.6" fill="currentColor" />
    </svg>
  );
}
function IconRate() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="13" r="7" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M12 13V9M12 13l3 2M10 3.5h4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}
function IconCalibre() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M8 19V10l4-5 4 5v9Z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M8 15h8" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}
function IconRange() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="2" fill="currentColor" />
      <circle cx="12" cy="12" r="6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeDasharray="2.6 2.2" />
      <circle cx="12" cy="12" r="9.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeDasharray="2.6 2.2" opacity="0.6" />
    </svg>
  );
}
function IconTorpedo() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 12h12l4-3v6l-4-3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" />
      <path d="M5 8.5 8 12 5 15.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
function IconPause() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M8.5 6v12M15.5 6v12" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}

function IconHeart() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 19.5s-6.8-4.3-6.8-9.2A3.8 3.8 0 0 1 12 8a3.8 3.8 0 0 1 6.8 2.3c0 4.9-6.8 9.2-6.8 9.2Z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M12 11v4M10 13h4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}
function IconHull() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="6" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}
function IconLaser() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="3.2" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M4 5l5.6 5.2M4 19l5.6-5.2M15 12h5.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}
function IconRain() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="7" cy="9" r="2" fill="currentColor" />
      <circle cx="15" cy="6.5" r="1.5" fill="currentColor" />
      <circle cx="17" cy="15" r="2.2" fill="currentColor" />
      <circle cx="9" cy="17" r="1.4" fill="currentColor" />
    </svg>
  );
}

function IconModeBurst() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 7h4M4 12h7M4 17h4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M13 7h7M15 12h5M13 17h7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" opacity="0.55" />
    </svg>
  );
}
function IconModePierce() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 12h18M16 7l5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="9" cy="12" r="2.6" fill="none" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}
function IconModeSlow() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M12 7v5l3 2" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}
function IconModeBlast() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="2.4" fill="currentColor" />
      <circle cx="12" cy="12" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="3 2.4" />
    </svg>
  );
}

const OFFER_ICON: Record<string, () => ReactNode> = {
  "mode-raffica": IconModeBurst,
  "mode-perforante": IconModePierce,
  "mode-rallentante": IconModeSlow,
  "mode-esplosiva": IconModeBlast,
  "life-heal": IconHeart,
  "up-hull": IconHull,
  "info-laser": IconLaser,
  "info-rain": IconRain,
  "gun-singolo": IconSingle,
  "gun-doppio": IconBurst,
  "gun-mitra": IconMitra,
  "gun-rosa": IconFan,
  "arm-cannon": IconTurret,
  "arm-missile": IconRocket,
  "arm-mortar": IconBomb,
  "up-rate": IconRate,
  "up-range": IconRange,
  "up-cal": IconCalibre,
  "wh-singolo": IconRocket,
  "wh-rada": IconFreeze,
  "wh-grappolo": IconCluster,
  "wh-ricerca": IconHoming,
  "wh-termobarica": IconBomb,
  "up-reload": IconRocket,
  "up-radius": IconCluster,
};

const OFFER_COPY: Record<string, string> = {
  "gun-singolo": "Colpo grosso e preciso: si ferma sul primo nemico che tocca.",
  "gun-doppio": "Due colpi paralleli sullo stesso mirino.",
  "gun-mitra": "Pioggia di colpi piccoli, un po' imprecisi.",
  "gun-rosa": "Ventaglio a corto raggio, come un colpo a pompa.",
  "arm-cannon": "Spara in avanti nel suo cono e non ruota.",
  "arm-missile": "Spara la testata scelta nella scheda Missili: la gittata dipende dalla testata.",
  "arm-mortar": "Bomba ad area sui nemici vicini, lenta.",
  "up-rate": "Tutte le torrette sparano più spesso.",
  "up-range": "Tutte le torrette arrivano più lontano.",
  "up-cal": "Tutte le torrette fanno più danno.",
  "wh-singolo": "Razzo dritto, un solo bersaglio.",
  "wh-rada": "Poco danno, ma rallenta tutto nella zona.",
  "wh-grappolo": "Si apre in più bombe: colpisce più volte.",
  "wh-ricerca": "Insegue il bersaglio e scoppia.",
  "wh-termobarica": "Esplosione enorme, ricarica lentissima.",
  "up-reload": "Missili pronti prima.",
  "up-radius": "Esplosioni dei missili più larghe.",
};

type ShopAction = { id: string; label: string; cost: number | null; disabled: boolean };
type ShopCard = {
  key: string;
  name: string;
  icon: string;
  copy?: string;
  stat: string;
  level: number | null;
  max: number;
  selected: boolean;
  main: ShopAction | null;
  side: ShopAction | null;
};
type ShopSection = { key: string; title: string; note: string; cards: ShopCard[] };
type ShopTab = { key: string; title: string; ready: boolean; groups: ShopSection[] };
type HudState = {
  wave: number;
  earthHP: number;
  exp: number;
  score?: number;
  lunarEnergy: number;
  highscore: number;
  phase?: string;
  flash: number;
  veil: number;
  zoom?: number;
  finale?: { score: number; wave: number; highscore: number; lastScore?: number | null; lastWave?: number | null } | null;
  shield?: number;
  freezeLeft?: number;
  boss?: boolean;
  bossHp?: number;
  bossMax?: number;
  bossShielded?: boolean;
  bossName?: string | null;
  bossPhase?: number;
  bossWeak?: "open" | "charge" | "closed" | null;
  /** v26: vita massima, avvisi del boss (laser, scatto) e lampo rosso del laser. */
  earthMax?: number;
  bossAlert?: { kind: "laser" | "dash"; text: string; hot: boolean } | null;
  laserFlash?: number;
  shop?: boolean;
  shopKind?: "wave" | "freeze" | null;
  guide?: boolean;
  resume?: { wave: number; exp: number } | null;
  bossHint?: { angle: number; warn?: boolean; tele?: boolean } | null;
  /** v28: siluro, visibile solo con il boss fuori gittata di tutte le armi. */
  torpedo?: { available: boolean; ready: boolean; cd: number; cdMax: number; flying: number } | null;
  placing?: string | null;
  placeMsg?: string;
  placeLocked?: boolean;
  placeValid?: boolean;
  placeTouch?: boolean;
  placeCost?: number;
  placeAnchor?: { x: number; y: number } | null;
  turretPanel?: {
    index: number;
    total: number;
    kind: string;
    name: string;
    mode: string | null;
    modeName: string | null;
    note: string;
    target: string;
    stats: { k: string; v: string }[];
    targets: { id: string; name: string; hint: string; selected: boolean }[];
    cards: ShopCard[];
  } | null;
  guns?: { id: string; name: string; level: number; selected: boolean }[];
  tabs?: ShopTab[];
  bossTele?: { angle: number; left: number } | null;
  lastRun?: { score: number; wave: number } | null;
  paused?: boolean;
  muted?: boolean;
  turretMax?: number;
};

function ZoomRail({ value, onChange }: { value: number; onChange: (t: number) => void }) {
  const track = useRef<HTMLDivElement>(null);
  const drag = useRef(false);
  function apply(clientY: number) {
    const el = track.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const t = Math.min(1, Math.max(0, (clientY - rect.top) / Math.max(1, rect.height)));
    onChange(1 - t);
  }
  return (
    <div
      className="et-zoom"
      onWheel={(e) => onChange(Math.min(1, Math.max(0, value + Math.sign(e.deltaY) * 0.08)))}
    >
      <span>Largo</span>
      <div
        className="et-zoom-track"
        ref={track}
        role="slider"
        aria-label="Zoom tattico"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(value * 100)}
        onPointerDown={(e) => {
          drag.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          apply(e.clientY);
        }}
        onPointerMove={(e) => {
          if (drag.current) apply(e.clientY);
        }}
        onPointerUp={() => {
          drag.current = false;
        }}
        onPointerCancel={() => {
          drag.current = false;
        }}
      >
        <i style={{ top: `${(1 - value) * 100}%` }} />
      </div>
      <span>Vicino</span>
    </div>
  );
}

function ShopCardView({ card, exp, buy }: { card: ShopCard; exp: number; buy: (id: string) => void }) {
  const Icon = OFFER_ICON[card.icon] ?? IconSingle;
  const price = (a: ShopAction) => (a.cost == null ? a.label : `${a.label} · ${a.cost}`);
  const main = card.main;
  const side = card.side;
  const short = [main, side].find((a) => a && a.disabled && a.cost != null && a.cost > exp);
  return (
    <div className={card.selected ? "et-buy is-on" : "et-buy"}>
      <Icon />
      <span>
        <b>
          {card.name}
          {card.level != null && card.max > 0 ? <i className="et-lvl et-nowrap">Liv. {card.level}/{card.max}</i> : null}
        </b>
        <small>
          {card.copy || OFFER_COPY[card.key] || ""} {card.stat ? <span className="et-stat">{card.stat}.</span> : null}
        </small>
        {short && short.cost != null ? <small className="et-need">Servono {short.cost - exp} punti</small> : null}
      </span>
      <span className="et-buy-acts">
        {main ? (
          <button type="button" disabled={main.disabled} onClick={() => buy(main.id)}>
            {price(main)}
          </button>
        ) : null}
        {side ? (
          <button type="button" className="is-up" disabled={side.disabled} onClick={() => buy(side.id)}>
            {price(side)}
          </button>
        ) : null}
      </span>
    </div>
  );
}

const MAX_LEVEL = BALANCE.maxLevel;
const TURRET_MAX = BALANCE.turrets.max;
const LEVEL_PCT = Math.round((BALANCE.levelGrowth - 1) * 100);

/** Punto vicino al bordo dello schermo nella direzione del boss. */
function edgeSpot(angle: number) {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const t = Math.min(Math.abs(c) > 1e-3 ? (w / 2 - 70) / Math.abs(c) : Infinity, Math.abs(s) > 1e-3 ? (h / 2 - 110) / Math.abs(s) : Infinity);
  return { x: w / 2 + c * t, y: h / 2 - s * t };
}

function DefenseHud({ state, api, aiming, onRestart, onQuit }: { state: HudState; api: { current: EarthApi | null }; aiming: boolean; onRestart: () => void; onQuit: () => void }) {
  const [extrasOpen, setExtrasOpen] = useState(false);
  const frozen = (state.freezeLeft ?? 0) > 0;
  const ready = state.lunarEnergy >= 100 && !frozen;
  const shop = Boolean(state.shop);
  const placing = state.placing ?? null;
  const exp = Math.floor(state.exp);
  const bossMax = state.bossMax ?? 0;
  const buy = (id: string) => api.current?.buyDefenseUpgrade(id);
  const guide = Boolean(state.guide);
  const waveLabel = state.boss ? `Boss ${state.wave}` : shop ? `Fine ${state.wave}` : `O${state.wave}`;
  const paused = Boolean(state.paused);
  const rec = Math.max(state.highscore, Math.floor(state.score ?? 0));
  const freezeShop = state.shopKind === "freeze";
  const ownedGuns = state.guns ?? [];
  const gunShort: Record<string, string> = {
    "gun-singolo": "1",
    "gun-doppio": "2",
    "gun-mitra": "Mit",
    "gun-rosa": "Rosa",
  };
  const hint = state.bossHint;
  const resume = state.resume;
  const tabs = state.tabs ?? [];
  const [tabKey, setTabKey] = useState("gun");
  const tabHist = useRef<string[]>([]);
  const [canBack, setCanBack] = useState(false);
  const tab = tabs.find((t) => t.key === tabKey) ?? tabs[0];
  const goTab = (key: string, record = true) => {
    if (!key || key === tabKey) return;
    if (record) tabHist.current = [...tabHist.current, tabKey];
    setTabKey(key);
    setCanBack(record ? tabHist.current.length > 0 : tabHist.current.length > 0);
  };
  const goBack = () => {
    const prev = tabHist.current.pop();
    if (!prev) {
      setCanBack(false);
      return;
    }
    setTabKey(prev);
    setCanBack(tabHist.current.length > 0);
  };
  const guideRef = useRef<HTMLDivElement>(null);
  const shopRef = useRef<HTMLDivElement>(null);
  const pauseRef = useRef<HTMLDivElement>(null);
  const shopOpen = shop && !placing && !guide;
  useEffect(() => {
    if (!shopOpen) {
      tabHist.current = [];
      setTabKey("gun");
      setCanBack(false);
    }
  }, [shopOpen]);
  useFocusTrap(guideRef, guide);
  useFocusTrap(shopRef, shopOpen, freezeShop ? () => buy("shop-close") : undefined);
  useFocusTrap(pauseRef, paused, () => buy("unpause"));
  const tpRef = useRef<HTMLElement>(null);
  const chipRef = useRef<HTMLDivElement>(null);
  const goRef = useRef<HTMLButtonElement>(null);
  const tp = state.turretPanel ?? null;
  const placeValid = state.placeValid !== false;
  // Desktop (puntatore fine): con la posizione fissata Conferma e Annulla stanno accanto alla torretta; sul telefono resta la barra in basso.
  const chip = Boolean(placing && state.placeLocked && !state.placeTouch && state.placeAnchor);
  useFocusTrap(tpRef, Boolean(tp) && !guide, () => buy("tpanel-close"));
  useFocusTrap(chipRef, chip, () => buy("place-no"));
  // Tastiera nel piazzamento: Invio conferma (se valido), Esc annulla.
  useEffect(() => {
    if (!placing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !chip) {
        e.preventDefault();
        buy("place-no");
      } else if (e.key === "Enter") {
        const onField = e.target instanceof HTMLButtonElement && (e.target as HTMLElement).closest(".et-place-chip, .et-place-bar, .et-tpanel, .et-modal");
        if (!onField && state.placeLocked && placeValid) {
          e.preventDefault();
          buy("place-ok");
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placing, chip, state.placeLocked, placeValid]);
  /** Schede dello shop: frecce sinistra/destra, Home e Fine spostano la scheda attiva (tabindex mobile). */
  const onTabKey = (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    const i = tabs.findIndex((t) => t.key === tab?.key);
    let next = -1;
    if (e.key === "ArrowRight") next = (i + 1) % tabs.length;
    else if (e.key === "ArrowLeft") next = (i - 1 + tabs.length) % tabs.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = tabs.length - 1;
    if (next < 0) return;
    e.preventDefault();
    goTab(tabs[next].key);
    const el = document.getElementById(`et-shop-tab-${tabs[next].key}`);
    el?.focus();
  };
  return (
    <>
      <div className={[ "et-def-hud", frozen ? "is-frozen" : "", aiming ? "is-aiming" : "", extrasOpen ? "is-extras" : "" ].filter(Boolean).join(" ")} data-aiming={aiming ? "1" : "0"}>
        <div className="et-def-bar">
          {!shop && !guide && !placing ? (
            <button type="button" className="et-pause" aria-label="Pausa" data-testid="def-pause-btn" onClick={() => buy("pause")}>
              <IconPause />
            </button>
          ) : null}
          <span className="et-def-core-hp" data-testid="def-hp" aria-label={`Integrità Terra ${Math.round(state.earthHP)} su ${state.earthMax ?? 100}`}>
            <span className="et-def-hp" aria-hidden="true"><i style={{ width: `${Math.max(0, Math.min(100, (state.earthHP / (state.earthMax ?? 100)) * 100))}%` }} /></span>
            <span>{Math.round(state.earthHP)} HP</span>
          </span>
          <span className="et-def-pt" data-testid="def-score" aria-label={`${exp} punti`}>{exp} pt</span>
          <button
            type="button"
            className={extrasOpen ? "et-def-ext-btn is-on" : "et-def-ext-btn"}
            aria-expanded={extrasOpen}
            aria-label="Dettagli e comandi extra"
            data-testid="def-extras-btn"
            onClick={() => setExtrasOpen((v) => !v)}
          >
            <span className="et-def-w">{waveLabel}</span>
            <ChevronDown aria-hidden="true" />
          </button>
          <div className="et-def-extras" data-testid="def-extras">
            {state.shield ? (
              <span className="is-shield" aria-label={`Scudo, ${state.shield} colpi`}>
                <IconShield />
                {state.shield}
              </span>
            ) : null}
            {frozen ? <span className="is-freeze">Gelo {Math.ceil(state.freezeLeft ?? 0)} s</span> : null}
            {frozen && !shop && !guide ? (
              <button type="button" className="et-freeze-shop" onClick={() => buy("freeze-shop")}>
                Shop
              </button>
            ) : null}
            <span className="et-def-rec" aria-label={`Record ${rec}`}>Rec {rec}</span>
            {state.lastRun ? <span className="et-def-last" aria-label={`Ultima partita ${state.lastRun.score}`}>Ult {state.lastRun.score}</span> : null}
            <button
              type="button"
              className={ready ? "et-lunar is-ready" : "et-lunar"}
              aria-label="Impulso lunare"
              disabled={!ready}
              onClick={() => api.current?.triggerLunarPulse()}
            >
              <svg className="et-lunar-ring" viewBox="0 0 36 36" aria-hidden="true">
                <circle cx="18" cy="18" r="15.5" />
                <circle
                  cx="18"
                  cy="18"
                  r="15.5"
                  style={{ strokeDasharray: `${(Math.max(0, Math.min(100, state.lunarEnergy)) / 100) * 97.4} 97.4` }}
                />
              </svg>
              <IconLunar />
            </button>
          </div>
        </div>
        {bossMax > 0 && state.bossName ? (
          <span className={`et-bossname${state.bossWeak === "open" ? " is-open" : state.bossWeak === "charge" ? " is-charge" : ""}`} aria-live="polite">
            {state.bossName}
            {state.bossName === "Asteroide Anomalo" ? (state.bossPhase === 2 ? " · nucleo instabile" : " · corazza") : ""}
            {state.bossWeak === "open" ? " · punto debole scoperto!" : state.bossWeak === "charge" ? " · in carica…" : ""}
          </span>
        ) : null}
        {bossMax > 0 ? (
          <span className={state.bossShielded ? "et-bossbar is-shielded" : "et-bossbar"} aria-label="Integrità del boss">
            <i style={{ width: `${Math.max(0, Math.min(100, ((state.bossHp ?? 0) / bossMax) * 100))}%` }} />
          </span>
        ) : null}
        <div className="et-def-acts">
          {ownedGuns.length > 1 && !shop && !guide ? (
            <div className="et-gun-switch" role="group" aria-label="Colpo del cannone">
              {ownedGuns.map((g) => (
                <button key={g.id} type="button" className={g.selected ? "is-on" : ""} onClick={() => buy(g.id)}>
                  {gunShort[g.id] ?? g.name}
                </button>
              ))}
            </div>
          ) : null}
          {state.torpedo?.available && !shop && !guide && !placing ? (
            <button
              type="button"
              className={state.torpedo.ready ? "et-torpedo is-ready" : "et-torpedo"}
              disabled={!state.torpedo.ready}
              aria-keyshortcuts="T"
              aria-label={state.torpedo.ready ? "Lancia il siluro: spinge il boss verso la zona di tiro (tasto T)" : state.torpedo.flying ? "Siluro in volo" : `Siluro in ricarica, ${Math.ceil(state.torpedo.cd)} secondi`}
              title="Il boss è fuori gittata: il siluro lo spinge verso la zona di tiro (T)"
              onClick={() => buy("torpedo")}
            >
              <IconTorpedo />
              <span>{state.torpedo.ready ? "Siluro · boss fuori gittata" : state.torpedo.flying ? "Siluro in volo…" : `Siluro ${Math.ceil(state.torpedo.cd)} s`}</span>
              <kbd aria-hidden="true">T</kbd>
            </button>
          ) : null}
        </div>
      </div>
      {hint && !shop && !guide && !placing ? (
        <div
          className={hint.tele ? "et-boss-arrow is-tele" : hint.warn ? "et-boss-arrow is-warn" : "et-boss-arrow"}
          style={{
            left: `${edgeSpot(hint.angle).x}px`,
            top: `${edgeSpot(hint.angle).y}px`,
            transform: "translate(-50%, -50%)",
          }}
        >
          <i style={{ transform: `rotate(${-hint.angle}rad)` }} />
          {hint.tele ? "Teletrasporto" : hint.warn ? "Boss in arrivo" : "Boss"}
        </div>
      ) : null}
      {state.bossTele && !shop && !guide ? (
        <div className="et-glitch" aria-hidden="true">
          <p data-text="SEGNALE BOSS // RIPOSIZIONAMENTO">SEGNALE BOSS // RIPOSIZIONAMENTO</p>
          <small>{`0x${Math.floor(state.bossTele.left * 4095).toString(16).padStart(3, "0").toUpperCase()} · ${Math.round(state.bossTele.left * 100)}%`}</small>
        </div>
      ) : null}
      {placing ? (() => {
        const touch = Boolean(state.placeTouch);
        const verb = touch ? "trascina" : "clicca";
        const goLabel = state.placeLocked && !placeValid ? "Troppo vicina" : `Conferma${state.placeCost ? ` · ${state.placeCost}` : ""}`;
        const goOff = !state.placeLocked || !placeValid;
        const msg = !state.placeLocked
          ? touch ? "Tocca o trascina intorno alla Terra" : "Muovi il mouse e clicca per fissare la posizione"
          : !placeValid
            ? `Troppo vicina a un'altra torretta · ${verb} per spostare`
            : `Posizione fissata · ${verb} per spostare`;
        const tone = state.placeLocked ? (placeValid ? " is-locked" : " is-bad") : "";
        if (chip && state.placeAnchor) {
          const vw = typeof window === "undefined" ? 1280 : window.innerWidth;
          const vh = typeof window === "undefined" ? 800 : window.innerHeight;
          const w = Math.min(272, vw - 16);
          const x = Math.min(Math.max(state.placeAnchor.x, 8 + w / 2), vw - 8 - w / 2);
          // Capovolgi prima che il chip (12 px sotto, ~96 px di altezza) finisca sulla HUD in basso.
          const hud = typeof document === "undefined" ? null : document.querySelector(".et-def-hud");
          const limit = hud ? hud.getBoundingClientRect().top : vh;
          const above = state.placeAnchor.y + 12 + 96 > limit;
          return (
            <div
              ref={chipRef}
              className={`et-place-chip${tone}${above ? " is-above" : ""}`}
              style={{ left: `${x}px`, top: `${state.placeAnchor.y}px` }}
              role="group"
              aria-label="Conferma posizione torretta"
            >
              <p aria-live="polite">{placeValid ? "Posizione fissata" : "Troppo vicina a un'altra torretta"}</p>
              <div>
                <button type="button" className="is-go" data-autofocus ref={goRef} disabled={goOff} onClick={() => buy("place-ok")}>
                  {goLabel}
                </button>
                <button type="button" onClick={() => buy("place-no")}>
                  Annulla
                </button>
              </div>
            </div>
          );
        }
        return (
          <div className={`et-place-bar${tone}`}>
            <p aria-live="polite">{msg}</p>
            <button type="button" className="is-go" disabled={goOff} onClick={() => buy("place-ok")}>
              {goLabel}
            </button>
            <button type="button" onClick={() => buy("place-no")}>
              Annulla
            </button>
          </div>
        );
      })() : null}
      {tp && !guide ? (
        <section className="et-tpanel" role="dialog" aria-label={`Torretta: ${tp.name} ${tp.index + 1}`} ref={tpRef}>
          <div className="et-grip" aria-hidden="true" />
          <header>
            <div>
              <h2>{tp.name}</h2>
              <span className="et-tpanel-sub">Torretta {tp.index + 1} di {tp.total} · {exp} punti</span>
            </div>
            <button type="button" className="et-icon-btn" aria-label="Chiudi pannello torretta" onClick={() => buy("tpanel-close")}>
              <X />
            </button>
          </header>
          <dl className="et-tstats">
            {tp.stats.map((st) => (
              <div key={st.k}>
                <dt>{st.k}</dt>
                <dd>{st.v}</dd>
              </div>
            ))}
          </dl>
          <h3 className="et-tpanel-h">Bersaglio</h3>
          <div
            className="et-ttarget"
            role="radiogroup"
            aria-label="Bersaglio della torretta"
            onKeyDown={(e) => {
              const grp = e.currentTarget;
              const i = tp.targets.findIndex((t) => t.selected);
              let n = -1;
              if (e.key === "ArrowRight" || e.key === "ArrowDown") n = (i + 1) % tp.targets.length;
              else if (e.key === "ArrowLeft" || e.key === "ArrowUp") n = (i - 1 + tp.targets.length) % tp.targets.length;
              if (n < 0) return;
              e.preventDefault();
              buy(`ttarget-${tp.targets[n].id}`);
              requestAnimationFrame(() => (grp.querySelector(`[data-t="${tp.targets[n].id}"]`) as HTMLElement | null)?.focus());
            }}
          >
            {tp.targets.map((t) => (
              <button
                key={t.id}
                type="button"
                role="radio"
                data-t={t.id}
                aria-checked={t.selected}
                tabIndex={t.selected ? 0 : -1}
                className={t.selected ? "is-on" : undefined}
                onClick={() => buy(`ttarget-${t.id}`)}
              >
                {t.name}
              </button>
            ))}
          </div>
          <p className="et-tpanel-note">{tp.targets.find((t) => t.selected)?.hint}</p>
          <h3 className="et-tpanel-h">Modalità di fuoco</h3>
          <p className="et-tpanel-note">{tp.note}</p>
          <div className="et-tpanel-list">
            {tp.cards.map((c) => (
              <ShopCardView key={c.key} card={c} exp={exp} buy={buy} />
            ))}
          </div>
          <p className="et-tpanel-note">Cadenza, Gittata e Calibro valgono per tutte le torrette e si comprano nello shop a fine ondata.</p>
        </section>
      ) : null}
      {guide ? (
        <div className="et-modal" role="dialog" aria-modal="true" aria-labelledby="et-guide-title">
          <div className="et-modal-card et-guide-card" ref={guideRef}>
            <header>
              <h2 id="et-guide-title">Difendi la Terra</h2>
            </header>
            <ol className="et-guide-list">
              <li><b>Mira.</b> Trascina sullo schermo: il cannone spara da solo. Le modalità Singolo, Doppio, Mitra e Rosa si sbloccano a parte e salgono fino al <span className="et-nowrap">Liv. {MAX_LEVEL}</span>.</li>
              <li><b>Spendi.</b> A fine ondata compri livelli, fino a {TURRET_MAX} torrette e testate per i missili. Ogni livello costa il {LEVEL_PCT}% in più del precedente.</li>
              <li><b>Il boss.</b> Una freccia lo annuncia; finché non è entrato nello schermo non si può colpire. Se è fuori gittata di tutte le armi compare il comando Siluro (tasto T): lo spinge verso la zona di tiro. La nave tesoro dorata lascia una moneta: toccala prima che l'anello si svuoti.</li>
              <li><b>Bonus.</b> Scudo, riparazione e Gelo cadono dai nemici: col Gelo i nemici si fermano ma torrette e scudo restano attivi. La super della Luna, a anello pieno, spazza nemici e colpi (non il boss).</li>
            </ol>
            {resume ? (
              <div className="et-resume">
                <button type="button" className="et-modal-go" onClick={() => buy("resume")}>
                  Riprendi ondata {resume.wave} · {resume.exp} punti
                </button>
                <button type="button" className="et-modal-alt" onClick={() => buy("guide-ok")}>
                  Nuova partita
                </button>
              </div>
            ) : (
              <button type="button" className="et-modal-go" onClick={() => buy("guide-ok")}>
                Combatti
              </button>
            )}
          </div>
        </div>
      ) : null}
      {paused ? (
        <div className="et-modal" role="dialog" aria-modal="true" aria-labelledby="et-pause-title">
          <div className="et-modal-card et-pause-card" ref={pauseRef}>
            <header>
              <h2 id="et-pause-title">Pausa</h2>
            </header>
            <p className="et-buy-note">Ondata {state.wave} · {exp} punti · Terra {Math.round(state.earthHP)}/{state.earthMax ?? 100} HP</p>
            <button type="button" className="et-modal-go" data-autofocus onClick={() => buy("unpause")}>
              Riprendi
            </button>
            <button type="button" className="et-modal-alt et-pause-opt" data-testid="def-mute-btn" onClick={() => buy("mute-toggle")}>
              {state.muted ? <VolumeX aria-hidden="true" /> : <Volume2 aria-hidden="true" />}
              <span>{state.muted ? "Suoni: disattivati" : "Suoni: attivi"}</span>
            </button>
            <button type="button" className="et-modal-alt" data-testid="def-guide-btn" onClick={() => buy("open-guide")}>
              Guida rapida
            </button>
            <button type="button" className="et-modal-alt" data-testid="def-restart-btn" onClick={onRestart}>
              Ricomincia
            </button>
            <button type="button" className="et-modal-alt" data-testid="def-quit-btn" onClick={onQuit}>
              Esci dalla partita
            </button>
          </div>
        </div>
      ) : null}
      {shopOpen ? (
        <div className="et-modal et-shop" role="dialog" aria-modal="true" aria-label={freezeShop ? "Shop del gelo" : "Shop fine ondata"}>
          <div className="et-modal-card et-shop-card" ref={shopRef}>
            <header>
              <div>
                <h2>{freezeShop ? "Shop del gelo" : `Fine ondata ${state.wave}`}</h2>
                <p className="et-wallet">Hai <b>{exp}</b> punti</p>
              </div>
            </header>
            <div className="et-shop-tabs" role="tablist" aria-label="Sezioni dello shop">
              {tabs.map((t) => (
                <button
                  key={t.key}
                  id={`et-shop-tab-${t.key}`}
                  type="button"
                  role="tab"
                  aria-selected={t.key === tab?.key}
                  aria-controls="et-shop-panel"
                  tabIndex={t.key === tab?.key ? 0 : -1}
                  className={t.key === tab?.key ? "is-on" : ""}
                  onClick={() => goTab(t.key)}
                  onKeyDown={onTabKey}
                >
                  <span className="et-shop-tab-label">{t.title}</span>
                  {t.ready ? (
                    <>
                      <i className="et-tab-dot" aria-hidden="true" />
                      <span className="et-sr">, acquistabile</span>
                    </>
                  ) : null}
                </button>
              ))}
            </div>
            <div className="et-modal-scroll" id="et-shop-panel" role="tabpanel" aria-labelledby={tab ? `et-shop-tab-${tab.key}` : undefined} tabIndex={0}>
              {tab?.key === "missile" && !(tab.groups ?? []).some((g) => g.cards.length) ? (
                <div className="et-shop-empty">
                  <p className="et-buy-sec">Testate</p>
                  <p className="et-buy-note">Piazza un lancia-missili per scegliere le testate.</p>
                  <button type="button" className="et-shop-link" onClick={() => goTab("tower")}>
                    Vai alle Torrette
                  </button>
                </div>
              ) : (
                (tab?.groups ?? []).map((sec) => (
                  <section key={sec.key}>
                    <p className="et-buy-sec">{sec.title}</p>
                    {sec.note ? <p className="et-buy-note">{sec.note}</p> : null}
                    <div className="et-buy-list">
                      {sec.cards.map((card) => (
                        <ShopCardView key={card.key} card={card} exp={exp} buy={buy} />
                      ))}
                    </div>
                  </section>
                ))
              )}
            </div>
            <div className="et-shop-foot">
              <button type="button" className="et-modal-alt et-shop-back" disabled={!canBack} onClick={goBack}>
                Indietro
              </button>
              <button
                type="button"
                className="et-modal-go"
                onClick={() => buy(freezeShop ? "shop-close" : "shop-next")}
              >
                {freezeShop ? "Torna al gelo" : "Continua"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])';

/**
 * Tiene il focus dentro una finestra modale finché è aperta: Tab e Maiusc+Tab girano tra i suoi controlli,
 * Esc chiama onEscape. Alla chiusura il focus torna dove era prima.
 */
function useFocusTrap(ref: RefObject<HTMLElement | null>, active: boolean, onEscape?: () => void) {
  const escRef = useRef(onEscape);
  escRef.current = onEscape;
  useEffect(() => {
    if (!active) return;
    const root = ref.current;
    if (!root) return;
    const before = document.activeElement as HTMLElement | null;
    const items = () => Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null || el === document.activeElement);
    const first = root.querySelector<HTMLElement>("[data-autofocus]") ?? items()[0];
    first?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && escRef.current) {
        e.preventDefault();
        escRef.current();
        return;
      }
      if (e.key !== "Tab") return;
      const list = items();
      if (!list.length) return;
      const i = list.indexOf(document.activeElement as HTMLElement);
      if (e.shiftKey && (i <= 0)) {
        e.preventDefault();
        list[list.length - 1].focus();
      } else if (!e.shiftKey && (i === -1 || i === list.length - 1)) {
        e.preventDefault();
        list[0].focus();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      if (before && document.contains(before)) before.focus({ preventScroll: true });
    };
  }, [active, ref]);
}

const TUTORIAL_KEY = "earthtrip-tutorial";

function tutorialHidden() {
  try {
    return localStorage.getItem(TUTORIAL_KEY) === "nascondi";
  } catch {
    return false;
  }
}

const TUTORIAL_STEPS = [
  {
    title: "Ruota il globo",
    body: "Trascina con un dito o col mouse per girare la Terra. Pizzica o usa la rotella per avvicinarti: sotto i 180 km si apre la mappa della superficie. Tocca un satellite per la sua scheda.",
  },
  {
    title: "Il dock in basso",
    body: "ISS e Luna ti portano lì in volo, Globale torna alla vista intera, Superficie scende sulla mappa, Astro mostra assi e orbite e apre il Sistema solare, Pannello apre livelli, satelliti e ora simulata.",
  },
  {
    title: "Difendi la Terra",
    body: "Il pulsante in alto a destra avvia il gioco: mira trascinando, compra torrette e missili a fine ondata e resisti ai boss. Puoi mettere in pausa quando vuoi.",
  },
] as const;

/** Tutorial di 3 passaggi mostrato al primo avvio; «Non mostrare più» lo salva in localStorage. */
function Tutorial({ onClose }: { onClose: () => void }) {
  const [step, setStep] = useState(0);
  const [never, setNever] = useState(true);
  const card = useRef<HTMLDivElement>(null);
  const close = () => {
    try {
      if (never) localStorage.setItem(TUTORIAL_KEY, "nascondi");
      else localStorage.removeItem(TUTORIAL_KEY);
    } catch {
      /* memoria bloccata: il tutorial ricomparirà al prossimo avvio */
    }
    onClose();
  };
  useFocusTrap(card, true, close);
  const s = TUTORIAL_STEPS[step];
  const last = step === TUTORIAL_STEPS.length - 1;
  return (
    <div className="et-modal et-tutorial" role="dialog" aria-modal="true" aria-labelledby="et-tut-title">
      <div className="et-modal-card" ref={card} data-step={step + 1}>
        <header>
          <div>
            <p className="et-tut-step">Passo {step + 1} di {TUTORIAL_STEPS.length}</p>
            <h2 id="et-tut-title">{s.title}</h2>
          </div>
        </header>
        <p className="et-tut-body">{s.body}</p>
        <ol className="et-tut-dots" aria-hidden="true">
          {TUTORIAL_STEPS.map((x, i) => (
            <li key={x.title} className={i === step ? "is-on" : ""} />
          ))}
        </ol>
        <label className="et-tut-never">
          <input type="checkbox" checked={never} onChange={(e) => setNever(e.target.checked)} />
          Non mostrare più
        </label>
        <div className="et-tut-actions">
          {step > 0 ? (
            <button type="button" className="et-modal-alt" onClick={() => setStep((v) => v - 1)}>
              Indietro
            </button>
          ) : (
            <button type="button" className="et-modal-alt" onClick={close}>
              Salta
            </button>
          )}
          <button type="button" className="et-modal-go" data-autofocus onClick={() => (last ? close() : setStep((v) => v + 1))}>
            {last ? "Inizia" : "Avanti"}
          </button>
        </div>
      </div>
    </div>
  );
}
