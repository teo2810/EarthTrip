import { useEffect, useRef, useState } from "react";
import { addScore, isHighScore, isStorageAvailable, loadScores, sanitizeInitials, type ScoreEntry } from "@/earth/arcade-lb";

export type PendingScore = { score: number; wave: number };

export function ArcadeLeaderboard({
  open,
  onClose,
  pending,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  pending?: PendingScore | null;
  onSaved?: () => void;
}) {
  const [scores, setScores] = useState<ScoreEntry[]>([]);
  const [name, setName] = useState("YOU");
  const [entering, setEntering] = useState(false);
  const [highlightAt, setHighlightAt] = useState<number | null>(null);
  const [storageOk, setStorageOk] = useState(true);
  const inputRef = useRef<HTMLInputElement>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);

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
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const submit = () => {
    if (!pending) return;
    const { list, entry } = addScore(name, pending.score, pending.wave);
    setScores(list);
    setHighlightAt(entry.at);
    setEntering(false);
    onSaved?.();
  };

  return (
    <div
      className="et-arcade-lb"
      role="dialog"
      aria-modal="true"
      aria-label="Tabellone record"
      data-testid="arcade-lb-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="et-arcade-card">
        <header>
          <h2>HIGH SCORES</h2>
          <button type="button" className="et-arcade-x" onClick={onClose} aria-label="Chiudi tabellone">
            ×
          </button>
        </header>

        {!storageOk ? (
          <p className="et-arcade-warn" role="status" data-testid="arcade-lb-warn">
            Memoria browser bloccata: i record restano solo in questa sessione.
          </p>
        ) : null}

        {entering && pending ? (
          <div className="et-arcade-enter" data-testid="arcade-lb-enter">
            <p className="blink">NEW HIGH SCORE!</p>
            <p className="et-arcade-pts">
              {pending.score.toLocaleString("it-IT")} PT · ONDA {pending.wave}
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
                SALVA
              </button>
            </div>
          </div>
        ) : (
          <ol className="et-arcade-list" data-testid="arcade-lb-list">
            {scores.length === 0 ? (
              <li className="empty">NESSUN RECORD ANCORA</li>
            ) : (
              scores.map((s, i) => (
                <li key={`${s.at}-${i}`} className={highlightAt === s.at ? "is-new" : undefined}>
                  <span className="rank">{String(i + 1).padStart(2, "0")}</span>
                  <span className="name">{s.name}</span>
                  <span className="score">{s.score.toLocaleString("it-IT")}</span>
                  <span className="wave">W{s.wave}</span>
                </li>
              ))
            )}
          </ol>
        )}

        <footer>
          <button type="button" onClick={onClose} data-testid="arcade-lb-close">
            CHIUDI
          </button>
        </footer>
      </div>
    </div>
  );
}
