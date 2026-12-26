// Looks for texts that make a rule slow, and compares the answers of two commits on random texts.
import { load } from "./load.mjs";
const [, , before, now] = process.argv;
const old = await load(before);
const fresh = await load(now);
const PIECES = ["1", "a", "g", "gg", ":", "::", ".", "-", " ", ",", "00", "000", ", ", "B.", "Com", "me", "/", "@", "2010", "10:30", "٣", "\u060c", "★", "'"];
let seed = 7;
const pick = (n) => (seed = (seed * 48271) % 2147483647) % n;
const some = (n) => Array.from({ length: n }, () => PIECES[pick(PIECES.length)]).join("");
const worst = [0, ""];
const changed = new Map();
const end = performance.now() + 40_000;
let count = 0;
while (performance.now() < end) {
  const piece = some(1 + pick(4));
  const text = fresh.tidyBio((some(pick(3)) + piece.repeat(320) ).slice(0, 316) + some(pick(3))).slice(0, 320);
  const started = performance.now();
  fresh.bioProblem(text);
  const took = performance.now() - started;
  if (took > worst[0] && count > 200) { worst[0] = took; worst[1] = text.slice(0, 40); }
  const short = fresh.tidyBio(some(2 + pick(9)));
  const [a, b] = [old.bioProblem(short), fresh.bioProblem(short)];
  if (a !== b) { const key = `${a} -> ${b}`; changed.set(key, [...(changed.get(key) ?? []), short]); }
  count += 1;
}
console.log(`${count} long texts, slowest ${worst[0].toFixed(2)} ms ${JSON.stringify(worst[1])}`);
for (const [key, list] of changed) console.log(key, list.length, list.slice(0, 12).map((one) => JSON.stringify(one)).join("  "));
