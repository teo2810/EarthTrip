import { useCallback, useEffect, useRef, useState } from "react";
import { addScore, isHighScore, isStorageAvailable, loadScores, sanitizeInitials, type ScoreEntry } from "@/earth/arcade-lb";
import { buildShareUrl, readShareHash, stripShareHash, type SharedEntry } from "@/earth/arcade-lb-share";
import { PNG_FILENAME, renderLeaderboardPng } from "@/earth/arcade-lb-image";

export type PendingScore = { score: number; wave: number };

type Tab = "local" | "shared";
type SharedState = { rows: SharedEntry[] } | { invalid: true } | null;

const SHARE_TITLE = "EarthTrip · Tabellone Difendi la Terra";
const BAR_SEGMENTS = 14;

function isAbort(e: unknown): boolean {
  return Boolean(e && typeof e === "object" && (e as { name?: string }).name === "AbortError");
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback classico sotto
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

function clearShareHash() {
  try {
    if (readShareHash(window.location.hash).kind === "none") return;
    const next = window.location.pathname + window.location.search + stripShareHash(window.location.hash);
    window.history.replaceState(window.history.state, "", next);
  } catch {
    // ignora
  }
}

/** Trofeo vettoriale coerente con la scheda PNG v36. */
function TrophySvg() {
  return (
    <svg className="et-arcade-trophy" viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <linearGradient id="et-lb-gold" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fff1b0" />
          <stop offset="52%" stopColor="#ffd04d" />
          <stop offset="100%" stopColor="#d98916" />
        </linearGradient>
      </defs>
      <circle cx="32" cy="32" r="29" fill="rgba(255, 208, 77, 0.09)" stroke="#ffd04d" strokeWidth="1.6" />
      <path d="M18 19 H12 V26 C12 31 16 34 21 34" fill="none" stroke="#f7b831" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M46 19 H52 V26 C52 31 48 34 43 34" fill="none" stroke="#f7b831" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M19 16 H45 V28 C45 36 39 41 32 41 C25 41 19 36 19 28 Z" fill="url(#et-lb-gold)" />
      <polygon points="32,21 33.9,25.2 38.5,25.7 35,28.7 36,33.2 32,30.8 28,33.2 29,28.7 25.5,25.7 30.1,25.2" fill="#4f2900" />
      <rect x="29.5" y="40" width="5" height="6" fill="#e69a1e" />
      <rect x="23" y="45" width="18" height="3.5" rx="1" fill="#f7b831" />
      <rect x="20" y="48.5" width="24" height="4" rx="1" fill="#c97a10" />
    </svg>
  );
}

export function ArcadeLeaderboard({
  open,
  onClose,
  onOpenRequest,
  pending,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  /** v35 · richiesta di apertura dalla modale stessa (link #lb=...). */
  onOpenRequest?: () => void;
  pending?: PendingScore | null;
  onSaved?: () => void;
}) {
  const [scores, setScores] = useState<ScoreEntry[]>([]);
  const [name, setName] = useState("YOU");
  const [entering, setEntering] = useState(false);
  const [highlightAt, setHighlightAt] = useState<number | null>(null);
  const [storageOk, setStorageOk] = useState(true);
  const [shared, setShared] = useState<SharedState>(null);
  const [tab, setTab] = useState<Tab>("local");
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);
  const fbTimer = useRef<number | null>(null);
  const openRef = useRef(open);
  openRef.current = open;

  const showFeedback = useCallback((msg: string) => {
    setFeedback(msg);
    if (fbTimer.current) window.clearTimeout(fbTimer.current);
    if (msg) fbTimer.current = window.setTimeout(() => setFeedback(""), 3200);
  }, []);

  // v35 · link condiviso: apertura all'avvio e su hashchange (sola lettura, mai scrive i record locali)
  useEffect(() => {
    const check = () => {
      const r = readShareHash(window.location.hash);
      if (r.kind === "none") return;
      setShared(r.kind === "ok" ? { rows: r.rows } : { invalid: true });
      setTab("shared");
      if (!openRef.current) onOpenRequest?.();
    };
    check();
    window.addEventListener("hashchange", check);
    return () => window.removeEventListener("hashchange", check);
  }, [onOpenRequest]);

  const handleClose = useCallback(() => {
    clearShareHash();
    setShared(null);
    setTab("local");
    setFeedback("");
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      prevFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    } else if (!open && wasOpenRef.current) {
      const prev = prevFocusRef.current;
      prevFocusRef.current = null;
      if (prev && prev.isConnected) {
        window.setTimeout(() => prev.focus(), 0);
      }
    }
    wasOpenRef.current = open;
  }, [open]);

  useEffect(() => {
    if (!open) {
      setEntering(false);
      return;
    }
    setStorageOk(isStorageAvailable());
    setScores(loadScores());
    if (pending && isHighScore(pending.score)) {
      setEntering(true);
      setTab("local");
      const id = window.setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 40);
      return () => window.clearTimeout(id);
    }
    setEntering(false);
  }, [open, pending]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        handleClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, handleClose]);

  if (!open) return null;

  const submit = () => {
    if (!pending) return;
    const { list, entry } = addScore(name, pending.score, pending.wave);
    setScores(list);
    setHighlightAt(entry.at);
    setEntering(false);
    onSaved?.();
  };

  const sharedRows: SharedEntry[] = shared && "rows" in shared ? shared.rows : [];
  const sharedInvalid = Boolean(shared && "invalid" in shared);
  const view: Tab = shared && !entering ? tab : "local";
  const shown: SharedEntry[] = view === "shared" ? sharedRows : scores;
  const topScore = shown.length > 0 ? Math.max(1, shown[0].score) : 1;
  const canShare = !entering && shown.length > 0;

  const shareLink = async () => {
    if (!canShare || busy) return;
    const url = buildShareUrl(window.location.origin, window.location.pathname, window.location.search, shown);
    if (!url) return;
    setBusy(true);
    try {
      if (typeof navigator.share === "function") {
        try {
          await navigator.share({ title: SHARE_TITLE, text: "Guarda il mio tabellone di Difendi la Terra!", url });
          showFeedback("Link condiviso");
          return;
        } catch (e) {
          if (isAbort(e)) {
            showFeedback("");
            return;
          }
        }
      }
      showFeedback((await copyText(url)) ? "Link copiato" : "Copia non riuscita");
    } finally {
      setBusy(false);
    }
  };

  const shareImage = async () => {
    if (!canShare || busy) return;
    setBusy(true);
    try {
      const blob = await renderLeaderboardPng(shown, view === "shared" ? "TABELLONE CONDIVISO" : "");
      const file = new File([blob], PNG_FILENAME, { type: "image/png" });
      const nav = navigator as Navigator & { canShare?: (d?: ShareData) => boolean };
      if (typeof nav.share === "function" && typeof nav.canShare === "function") {
        let ok = false;
        try {
          ok = nav.canShare({ files: [file] });
        } catch {
          ok = false;
        }
        if (ok) {
          try {
            await nav.share({ files: [file], title: SHARE_TITLE, text: "Il mio tabellone di Difendi la Terra" });
            showFeedback("Immagine condivisa");
          } catch (e) {
            if (!isAbort(e)) showFeedback("Condivisione non riuscita");
          }
          return;
        }
      }
      let downloaded = false;
      try {
        const href = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = href;
        a.download = PNG_FILENAME;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(href), 4000);
        downloaded = true;
      } catch {
        downloaded = false;
      }
      let copied = false;
      try {
        if (navigator.clipboard?.write && typeof ClipboardItem !== "undefined") {
          await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
          copied = true;
        }
      } catch {
        copied = false;
      }
      showFeedback(
        downloaded && copied ? "Immagine scaricata e copiata" : downloaded ? "Immagine scaricata" : copied ? "Immagine copiata" : "Immagine non salvata",
      );
    } catch {
      showFeedback("Immagine non generata");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="et-arcade-lb"
      role="dialog"
      aria-modal="true"
      aria-label="Tabellone record"
      data-testid="arcade-lb-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div className="et-arcade-card">
        <span className="et-arcade-corner is-tl" aria-hidden="true" />
        <span className="et-arcade-corner is-tr" aria-hidden="true" />
        <span className="et-arcade-corner is-bl" aria-hidden="true" />
        <span className="et-arcade-corner is-br" aria-hidden="true" />

        <header className="et-arcade-head">
          <button type="button" className="et-arcade-x" onClick={handleClose} aria-label="Chiudi tabellone">
            ×
          </button>
          <span className="et-arcade-pill">DIFENDI LA TERRA</span>
          <div className="et-arcade-brand">EARTHTRIP</div>
          <h2 className="et-arcade-sub">
            <span className="et-arcade-sub-line" aria-hidden="true" />
            <span>{view === "shared" ? "CONDIVISO · HIGH SCORES" : "HIGH SCORES"}</span>
            <span className="et-arcade-sub-line" aria-hidden="true" />
          </h2>
        </header>

        {!storageOk && view === "local" ? (
          <p className="et-arcade-warn" role="status" data-testid="arcade-lb-warn">
            Memoria browser bloccata: i record restano solo in questa sessione.
          </p>
        ) : null}

        {shared && !entering ? (
          <div className="et-arcade-tabs" role="tablist" aria-label="Vista tabellone" data-testid="arcade-lb-tabs">
            <button
              type="button"
              role="tab"
              aria-selected={view === "shared"}
              className={view === "shared" ? "is-active" : undefined}
              onClick={() => setTab("shared")}
              data-testid="arcade-lb-tab-shared"
            >
              CONDIVISO
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === "local"}
              className={view === "local" ? "is-active" : undefined}
              onClick={() => setTab("local")}
              data-testid="arcade-lb-tab-local"
            >
              I TUOI RECORD
            </button>
          </div>
        ) : null}

        {entering && pending ? (
          <div className="et-arcade-enter" data-testid="arcade-lb-enter">
            <div className="et-arcade-enter-box">
              <p className="blink">NEW HIGH SCORE!</p>
              <p className="et-arcade-pts">
                <strong>{pending.score.toLocaleString("it-IT")}</strong> <span>PT</span>
                <span className="et-arcade-wave-pill">ONDA {pending.wave}</span>
              </p>
              <label className="et-arcade-label">
                <span>SIGLA (3 LETTERE)</span>
                <input
                  ref={inputRef}
                  type="text"
                  maxLength={3}
                  autoComplete="off"
                  spellCheck={false}
                  aria-label="Sigla 3 lettere"
                  data-testid="arcade-lb-input"
                  value={name}
                  onChange={(e) => setName(sanitizeInitials(e.target.value))}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      submit();
                    }
                  }}
                />
              </label>
              <div className="et-arcade-actions">
                <button type="button" className="is-primary" onClick={submit} data-testid="arcade-lb-save">
                  SALVA RECORD
                </button>
              </div>
            </div>
          </div>
        ) : view === "shared" && sharedInvalid ? (
          <p className="et-arcade-invalid" role="status" data-testid="arcade-lb-shared-invalid">
            LINK DEL TABELLONE NON VALIDO
          </p>
        ) : (
          <ol className="et-arcade-list" data-testid={view === "shared" ? "arcade-lb-shared-list" : "arcade-lb-list"}>
            {shown.length === 0 ? (
              <li className="empty">NESSUN RECORD ANCORA</li>
            ) : (
              shown.map((s, i) => {
                const isNew = view === "local" && highlightAt === (s as ScoreEntry).at;
                const rowKey = ("at" in s ? String((s as ScoreEntry).at) : "s") + "-" + String(i);
                if (i === 0) {
                  return (
                    <li key={rowKey} className={"et-arcade-hero" + (isNew ? " is-new" : "")} data-testid="arcade-lb-hero">
                      <TrophySvg />
                      <div className="et-arcade-hero-body">
                        <div className="et-arcade-hero-meta">
                          <span className="et-arcade-hero-tag">RECORD #1 · CAMPIONE</span>
                          <span className="et-arcade-wave-pill">ONDA {s.wave}</span>
                        </div>
                        <div className="et-arcade-hero-main">
                          <span className="name">{s.name}</span>
                          <span className="score">
                            {s.score.toLocaleString("it-IT")}
                            <em>PT</em>
                          </span>
                        </div>
                      </div>
                    </li>
                  );
                }
                const filled = Math.max(1, Math.min(BAR_SEGMENTS, Math.round((s.score / topScore) * BAR_SEGMENTS)));
                const tier = i === 1 ? "is-r2" : i === 2 ? "is-r3" : "is-rn";
                return (
                  <li key={rowKey} className={"et-arcade-row " + tier + (isNew ? " is-new" : "")}>
                    <span className="rank">{String(i + 1).padStart(2, "0")}</span>
                    <span className="name">{s.name}</span>
                    <span className="et-arcade-bar" aria-hidden="true">
                      {Array.from({ length: BAR_SEGMENTS }, (_, k) => (
                        <i key={k} className={k < filled ? "is-on" : undefined} />
                      ))}
                    </span>
                    <span className="score">{s.score.toLocaleString("it-IT")}</span>
                    <span className="wave">W{s.wave}</span>
                  </li>
                );
              })
            )}
          </ol>
        )}

        {!entering ? (
          <div className="et-arcade-share" data-testid="arcade-lb-share">
            <button type="button" onClick={shareLink} disabled={!canShare || busy} data-testid="arcade-lb-share-link" title={canShare ? "Condividi questo tabellone come link" : "Nessun record da condividere"}>
              CONDIVIDI LINK
            </button>
            <button type="button" onClick={shareImage} disabled={!canShare || busy} data-testid="arcade-lb-share-image" title={canShare ? "Salva o condividi questo tabellone come immagine" : "Nessun record da condividere"}>
              IMMAGINE
            </button>
            <p className="et-arcade-feedback" role="status" aria-live="polite" data-testid="arcade-lb-feedback">
              {feedback || (canShare && view === "shared" ? "Condividi il tabellone «Condiviso»" : "\u00a0")}
            </p>
          </div>
        ) : null}

        <footer>
          <button type="button" onClick={handleClose} data-testid="arcade-lb-close">
            CHIUDI
          </button>
        </footer>
      </div>
    </div>
  );
}
