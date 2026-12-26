// The new ipV6 against node's own judge, against the old one, and in time.
import net from "node:net";
import { load } from "./load.mjs";
const base = await load("52d340eb", "export { ipV6 };");
const head = await load("4967cfd0", "export { ipV6 };");
let seed = 11;
const pick = (n) => (seed = (seed * 48271) % 2147483647) % n;
const hex = () => pick(65536).toString(16);
const real = () => {
  const groups = [`2${pick(4096).toString(16).padStart(3, "0")}`, ...Array.from({ length: 7 }, hex)];
  const kind = pick(3);
  if (kind === 0) return groups.join(":");
  const left = 1 + pick(5), right = pick(7 - left);
  return `${groups.slice(0, left).join(":")}::${groups.slice(1, 1 + right).join(":")}`;
};
const WORDS = ["", "", "ip:", "my:ip:", "ip::", "facade:", "123456:"];
const ENDS = ["", "", ":port", ":port:ip", ":", ":facade"];
const missed = new Map();
const TRIES = 200_000;
let valid = 0;
for (let i = 0; i < TRIES; i += 1) {
  const address = real();
  if (!net.isIPv6(address)) throw new Error(address);
  valid += 1;
  const [front, back] = [WORDS[pick(WORDS.length)], ENDS[pick(ENDS.length)]];
  const text = `${front}${address}${back}`;
  const [a, b] = [base.ipV6(text), head.ipV6(text)];
  if (!b || a !== b) {
    const single = address.split(":").filter(Boolean).length < 2 ? "one group" : "more groups";
    const key = `${a ? "refused" : "passes"} -> ${b ? "refused" : "passes"} ${single} front ${JSON.stringify(front)} back ${JSON.stringify(back)}`;
    missed.set(key, [...(missed.get(key) ?? []), text]);
  }
}
console.log(`${valid} valid addresses with words round them; differences and misses:`);
for (const [key, list] of missed) console.log(String(list.length).padStart(7), key, list[0]);

// Every word of up to 7 parts from a small alphabet: where do old and new differ?
const PARTS = ["", "1", "a", "g", "12345"];
const changed = new Map();
let words = 0;
const walk = (parts, left) => {
  if (parts.length > 1) {
    const word = parts.join(":");
    words += 1;
    const [a, b] = [base.ipV6(word), head.ipV6(word)];
    if (a !== b) {
      const key = `${a} -> ${b}${parts.includes("12345") ? " with five hex letters" : ""}${/:::/u.test(word) ? " with three colons" : ""}`;
      changed.set(key, [...(changed.get(key) ?? []), word]);
    }
  }
  if (left > 0) for (const part of PARTS) walk([...parts, part], left - 1);
};
walk([], 7);
console.log(`\n${words} words from ${JSON.stringify(PARTS)}`);
for (const [key, list] of changed) console.log(String(list.length).padStart(7), key, list.slice(0, 6).join("  "));

// Time: every word of up to 3 pieces, repeated to 320 and to 5760 units (a text may grow 18 times in NFKD).
let worst = [0, ""];
for (const one of ["g:", ":g", "1:", ":", "::", "gg:1:", "1:gg:", "a", "g", "12345:", ":::", "g::"]) for (const two of ["", "g", "1", ":", "a:"]) for (const units of [320, 5760]) {
  const word = `1${(one + two).repeat(units)}`.slice(0, units) + ":1";
  const started = performance.now();
  head.ipV6(word);
  const took = performance.now() - started;
  if (took > worst[0]) worst = [took, `${JSON.stringify(one + two)} ${units}`];
}
console.log(`\nslowest ${worst[0].toFixed(2)} ms ${worst[1]}`);
