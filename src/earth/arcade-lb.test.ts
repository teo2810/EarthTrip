import test from "node:test";
import assert from "node:assert/strict";
import { addScore, isHighScore, isStorageAvailable, loadScores, resetMemoryScores, sanitizeInitials, MAX_SCORES, type StorageLike } from "./arcade-lb.ts";

function memStorage(): StorageLike {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => { m.set(k, v); },
  };
}

function throwingStorage(): StorageLike {
  return {
    getItem: () => { throw new Error("SecurityError: blocked"); },
    setItem: () => { throw new Error("QuotaExceededError: blocked"); },
  };
}

test("arcade-lb: sanitizeInitials pulisce a 3 caratteri A-Z0-9", () => {
  assert.equal(sanitizeInitials("abc!@#"), "ABC");
  assert.equal(sanitizeInitials("m4tteo"), "M4T");
  assert.equal(sanitizeInitials("  "), "");
});

test("arcade-lb: inserimento, ordinamento decrescente e tetto top 10", () => {
  resetMemoryScores();
  const st = memStorage();
  assert.deepEqual(loadScores(st), []);
  assert.equal(isHighScore(0, st), false);
  assert.equal(isHighScore(10, st), true);

  for (let i = 1; i <= 12; i += 1) {
    addScore("P" + i, i * 100, i, st, 1000 + i);
  }
  const list = loadScores(st);
  assert.equal(list.length, MAX_SCORES);
  assert.equal(list[0].score, 1200);
  assert.equal(list[MAX_SCORES - 1].score, 300);
  assert.equal(isHighScore(300, st), false);
  assert.equal(isHighScore(301, st), true);
});

test("arcade-lb: fallback in memoria se localStorage è bloccato (lancia eccezioni)", () => {
  resetMemoryScores();
  const blocked = throwingStorage();
  assert.deepEqual(loadScores(blocked), []);
  const { list, entry } = addScore("ace", 750, 5, blocked, 2000);
  assert.equal(entry.name, "ACE");
  assert.equal(list.length, 1);
  assert.equal(list[0].score, 750);
  assert.equal(loadScores(blocked)[0].name, "ACE");
});

test("arcade-lb: JSON corrotto in localStorage non blocca la lettura", () => {
  resetMemoryScores();
  const st = memStorage();
  st.setItem("earthtrip-arcade-lb", "{corrotto");
  assert.deepEqual(loadScores(st), []);
});

test("v33b · isStorageAvailable rileva localStorage funzionante vs bloccato", () => {
  assert.equal(isStorageAvailable(memStorage()), true);
  assert.equal(isStorageAvailable(throwingStorage()), false);
  assert.equal(isStorageAvailable(null), false);
});
