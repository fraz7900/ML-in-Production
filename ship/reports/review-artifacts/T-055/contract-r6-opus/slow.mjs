// Time of every pattern of the file on its own, on texts built from pieces: does it grow faster than the square of the length?
import { load } from "./load.mjs";
const INNER = "export { CAME_ALONG, NOT_ALLOWED, EMPTY, VISIBLE, ADDRESS, IP_V4, DEGREE, SITES, LONG_NUMBER, HONEST, HONEST_IF_FEW, NEXT_THING, ipV6, phoneNumber, asRead };";
const file = await load("4967cfd0", INNER);
const list = (name, all) => all.map((one, at) => [`${name}[${at}]`, one]);
const patterns = [...["CAME_ALONG", "NOT_ALLOWED", "EMPTY", "VISIBLE", "ADDRESS", "IP_V4", "DEGREE", "LONG_NUMBER", "NEXT_THING"].map((one) => [one, file[one]]),
  ...list("SITES", file.SITES), ...list("HONEST", file.HONEST), ...list("HONEST_IF_FEW", file.HONEST_IF_FEW), ["tidy", /\s+/gu], ["words", /[^\p{L}\p{N}:]+/gu]];
const PIECES = ["1", "0", "00", "000", "a", "g", "ab", ".", "..", ",", ", ", " ", "  ", ":", "::", "-", "/", "@", "@[", "www", ".me", "m.me", "B.Com", "B. ", "com", ".com", " . ", "2010", "2010-", "19", "1.1.1.", "255.", "10:30", "10:30-",
  "1,000", ",000", " 000", ".000", "1,00", "24/7", "2:255", "$", "★", "│", "!", "?", "(", "\u060c", "\u3002", "é", "\u0301", "\u200d"];
let seed = 5;
const pick = (n) => (seed = (seed * 48271) % 2147483647) % n;
const some = (n) => Array.from({ length: n }, () => PIECES[pick(PIECES.length)]).join("");
const text = (unit, front, back, length) => front + unit.repeat(Math.ceil(length / unit.length)).slice(0, length) + back;
const time = (run) => { const started = performance.now(); run(); return performance.now() - started; };
const least = (run) => Math.min(time(run), time(run), time(run));
const apply = (pattern, one) => () => { one.replace(new RegExp(pattern.source, pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`), ""); };
const ROUNDS = Number(process.argv[2] ?? 1500);
const worst = new Map(patterns.map(([name]) => [name, [0, ""]]));
const whole = [0, ""];
for (let i = 0; i < ROUNDS; i += 1) {
  const [unit, front, back] = [some(1 + pick(4)), some(pick(3)), some(pick(3))];
  const one = text(unit, front, back, 320);
  for (const [name, pattern] of patterns) {
    const took = least(apply(pattern, one));
    if (i > 100 && took > worst.get(name)[0]) worst.set(name, [took, unit, front, back]);
  }
  const all = file.tidyBio(one).slice(0, 320);
  const took = least(() => file.bioProblem(all));
  if (i > 100 && took > whole[0]) { whole[0] = took; whole[1] = all.slice(0, 50); }
}
console.log(`${ROUNDS} texts of 320 units, whole check slowest ${whole[0].toFixed(3)} ms ${JSON.stringify(whole[1])}`);
for (const [name, [took, unit, front, back]] of worst) {
  const grow = [320, 640, 1280, 2560].map((length) => least(apply(patterns.find(([one]) => one === name)[1], text(unit ?? "1", front ?? "", back ?? "", length))).toFixed(3));
  console.log(name.padEnd(18), took.toFixed(3).padStart(7), "ms; at 320, 640, 1280, 2560:", grow.join(" "), JSON.stringify([unit, front, back]));
}
// Letters that become many in NFKD, up to 320 of them, with digits and signs between.
let far = [0, ""];
for (let code = 0; code <= 0x1ffff; code += 1) {
  const letter = String.fromCodePoint(code);
  if (letter.normalize("NFKD").length < 3) continue;
  for (const unit of [letter, `${letter}1`, `${letter}.`, `${letter}:`, `${letter} `]) {
    const one = unit.repeat(320).slice(0, 320);
    const took = time(() => file.bioProblem(one));
    if (took > far[0]) far = [least(() => file.bioProblem(one)), `U+${code.toString(16)} ${JSON.stringify(unit)}`];
  }
}
console.log("letters that grow, slowest", far[0].toFixed(3), "ms", far[1]);
