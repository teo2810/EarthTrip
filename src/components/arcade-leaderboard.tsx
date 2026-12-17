import { useState, useEffect, useRef } from "react";

type ScoreEntry = {
  name: string;
  score: number;
  wave: number;
  at: number;
};

const LB_KEY = "earthtrip-arcade-lb";
const MAX = 10;

export function loadScores(): ScoreEntry[] {
  try {
    const raw = localStorage.getItem(LB_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.slice(0, MAX) : [];
  } catch {
    return [];
  }
}

export function addScore(name: string, score: number, wave: number): ScoreEntry[] {
  const list = loadScores();
  list.push({ name: name.slice(0, 3).toUpperCase() || "YOU", score, wave, at: Date.now() });
  list.sort((a, b) => b.score - a.score);
  const next = list.slice(0, MAX);
  try {
    localStorage.setItem(LB_KEY, JSON.stringify(next));
  } catch {}
  return next;
}

export function ArcadeLeaderboard({
  open,
  onClose,
  pending,
}: {
  open: boolean;
  onClose: () => void;
  pending?: { score: number; wave: number } | null;
}) {
  const [scores, setScores] = useState<ScoreEntry[]>([]);
  const [name, setName] = useState("YOU");
  const [entering, setEntering] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setScores(loadScores());
    if (pending && pending.score > 0) {
      setEntering(true);
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [open, pending]);

  if (!open) return null;

  const submit = () => {
    if (pending) {
      const next = addScore(name, pending.score, pending.wave);
      setScores(next);
      setEntering(false);
    }
  };

  return (
    <div className="et-arcade-lb" role="dialog" aria-modal="true" aria-label="Tabellone record">
      <div className="et-arcade-card">
        <header>
          <h2>HIGH SCORES</h2>
          <button type="button" onClick={onClose} aria-label="Chiudi">×</button>
        </header>

        {entering && pending ? (
          <div className="et-arcade-enter">
            <p className="blink">NEW HIGH SCORE!</p>
            <p>
              {pending.score.toLocaleString()} · Onda {pending.wave}
            </p>
            <label>
              Nome (3 lettere)
              <input
                ref={inputRef}
                maxLength={3}
                value={name}
                onChange={(e) => setName(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
                onKeyDown={(e) => e.key === "Enter" && submit()}
              />
            </label>
            <button type="button" onClick={submit}>
              SALVA
            </button>
          </div>
        ) : (
          <ol className="et-arcade-list">
            {scores.length === 0 ? (
              <li className="empty">Nessun record ancora</li>
            ) : (
              scores.map((s, i) => (
                <li key={s.at}>
                  <span className="rank">{i + 1}</span>
                  <span className="name">{s.name}</span>
                  <span className="score">{s.score.toLocaleString()}</span>
                  <span className="wave">W{s.wave}</span>
                </li>
              ))
            )}
          </ol>
        )}

        <footer>
          <button type="button" onClick={onClose}>
            CHIUDI
          </button>
        </footer>
      </div>
    </div>
  );
}
