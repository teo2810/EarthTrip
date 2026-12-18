import test from "node:test";
import assert from "node:assert/strict";
import { buildShareUrl, decodeLeaderboard, encodeLeaderboard, readShareHash, sanitizeShared, stripShareHash } from "./arcade-lb-share.ts";

const b64 = (s: string) => Buffer.from(s, "ascii").toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");

const rows = [
  { name: "ACE", score: 12500, wave: 9 },
  { name: "BOB", score: 8300, wave: 6 },
  { name: "Z9Z", score: 120, wave: 1 },
];

test("v35 share: round-trip codifica/decodifica, base64url senza + / =", () => {
  const enc = encodeLeaderboard(rows);
  assert.match(enc, /^[A-Za-z0-9_-]+$/);
  assert.deepEqual(decodeLeaderboard(enc), rows);
  assert.ok(enc.length < 60, "compatto: " + enc.length);
});

test("v35 share: max 10 righe e ordinamento decrescente", () => {
  const many = Array.from({ length: 14 }, (_, i) => ({ name: "P" + (i % 10), score: (i * 37) % 500, wave: i + 1 }));
  const dec = decodeLeaderboard(encodeLeaderboard(many))!;
  assert.equal(dec.length, 10);
  for (let i = 1; i < dec.length; i += 1) assert.ok(dec[i - 1].score >= dec[i].score);
  const unsorted = decodeLeaderboard(b64("1;AAA,10,1;BBB,900,3;CCC,50,2"))!;
  assert.deepEqual(unsorted.map((r) => r.name), ["BBB", "CCC", "AAA"]);
  const twelve = decodeLeaderboard(b64("1;" + Array.from({ length: 12 }, (_, i) => `AA${i % 10},${100 - i},1`).join(";")))!;
  assert.equal(twelve.length, 10);
});

test("v35 share: elenco vuoto -> stringa vuota, payload vuoto -> null", () => {
  assert.equal(encodeLeaderboard([]), "");
  assert.equal(decodeLeaderboard(""), null);
  assert.equal(decodeLeaderboard(null), null);
  assert.equal(buildShareUrl("https://x.test", "/EarthTrip/", "", []), "");
});

test("v35 share: payload corrotti / XSS / overflow rifiutati", () => {
  const bad = [
    "!!!",
    "====",
    "abc def",
    b64("2;AAA,10,1"),
    b64("1;"),
    b64("1;aaa,10,1"),
    b64("1;ABCD,10,1"),
    b64("1;<script>,10,1"),
    b64("1;<img src=x onerror=alert(1)>,1,1"),
    b64("1;AAA,-5,1"),
    b64("1;AAA,1.5,1"),
    b64("1;AAA,1000000000,1"),
    b64("1;AAA,10,0"),
    b64("1;AAA,10,10000"),
    b64("1;AAA,10"),
    b64("1;AAA,10,1,extra"),
    b64("1;AAA,NaN,1"),
    b64('{"a":1}'),
    b64("<script>alert(1)</script>"),
    "A".repeat(600),
    b64("1;AAA,10,1;") + "+",
  ];
  for (const b of bad) assert.equal(decodeLeaderboard(b), null, "deve rifiutare: " + b);
});

test("v35 share: sanitizeShared toglie campi extra e righe non valide", () => {
  const s = sanitizeShared([
    { name: "abc", score: 5, wave: 1, email: "x@y.z", html: "<b>" },
    { name: "OK!", score: "7", wave: "2" },
    { name: "BAD", score: Infinity, wave: 1 },
    { name: "NEG", score: -1, wave: 1 },
    null,
    "str",
    { name: "", score: 3, wave: 1 },
  ]);
  assert.deepEqual(s, [
    { name: "OK", score: 7, wave: 2 },
    { name: "ABC", score: 5, wave: 1 },
  ]);
  assert.deepEqual(Object.keys(s[0]).sort(), ["name", "score", "wave"]);
});

test("v35 share: lettura fragment #lb= valido, vuoto, corrotto, assente", () => {
  const enc = encodeLeaderboard(rows);
  assert.deepEqual(readShareHash("#lb=" + enc), { kind: "ok", rows });
  assert.deepEqual(readShareHash("lb=" + enc), { kind: "ok", rows });
  assert.deepEqual(readShareHash("#x=1&lb=" + enc), { kind: "ok", rows });
  assert.deepEqual(readShareHash(""), { kind: "none" });
  assert.deepEqual(readShareHash("#altro"), { kind: "none" });
  assert.deepEqual(readShareHash("#lboard=1"), { kind: "none" });
  assert.deepEqual(readShareHash("#lb="), { kind: "invalid" });
  assert.deepEqual(readShareHash("#lb"), { kind: "invalid" });
  assert.deepEqual(readShareHash("#lb=!!!"), { kind: "invalid" });
  assert.deepEqual(readShareHash("#lb=%E0%A4%A"), { kind: "invalid" });
});

test("v35 share: stripShareHash e URL", () => {
  assert.equal(stripShareHash("#lb=abc"), "");
  assert.equal(stripShareHash("#lb=abc&x=1"), "#x=1");
  assert.equal(stripShareHash("#x=1&lb=abc"), "#x=1");
  const url = buildShareUrl("https://teo2810.github.io", "/EarthTrip/", "", rows);
  assert.ok(url.startsWith("https://teo2810.github.io/EarthTrip/#lb="));
  assert.deepEqual(readShareHash(new URL(url).hash), { kind: "ok", rows });
});
