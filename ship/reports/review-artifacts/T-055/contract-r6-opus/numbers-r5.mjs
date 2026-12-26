// Which mobile numbers can still be written openly, every digit in its order and NO digit added?
// A number is cut into parts; each part is written in every form that the rules know; the parts are joined with ", ".
import { load } from "./load.mjs";
const commits = ["43390d9d", "18fa131e", "52d340eb"];
const rules = Object.fromEntries(await Promise.all(commits.map(async (one) => [one, (await load(one)).bioProblem])));

// Where a sign may stand in a part: the forms as patterns of digits, "d" a digit.
const FORMS = ["d-d", "d-dd", "dd-d", "dd-dd", "d.dd-d.dd", "d.dd-dd.dd", "dd.dd-d.dd", "dd.dd-dd.dd", "d:dd-d:dd", "dd:dd-dd:dd", "dddd", "dddd-dd", "dddd dddd", "dddd-dddd",
  "d.d.dd", "d.dd.dd", "dd.d.dd", "dd.dd.dd", "d.d.dddd", "dd.d.dddd", "d.dd.dddd", "dd.dd.dddd", "dddd-dd-dd", "d:d", "d:dd", "dd:d", "dd:dd", "ddd:d", "ddd:dd", "ddd:ddd", "d:ddd",
  "dd:ddd", "d:d-d", "d:dd-dd", "dd:dd-dd", "d:ddd-ddd", "dd:ddd-ddd", "ddd:ddd-ddd", "d,ddd", "dd,ddd", "ddd,ddd", "d,ddd,ddd", "dd,ddd,ddd", "d,dd,ddd", "dd,dd,ddd", "d,dd,dd,ddd"];
const size = (form) => form.split("d").length - 1;
const fill = (form, digits) => { let at = 0; return form.replace(/d/gu, () => digits[at++]); };
// The honest kinds that do not count at all, taken from the file (checked below against bioProblem itself).
const YEAR = "(?:19|20)\\d\\d", DAY = "(?:0?[1-9]|[12]\\d|3[01])", MONTH = "(?:0?[1-9]|1[0-2])", R = "(?:[01]?\\d|2[0-4])[.:][0-5][05]";
const FREE = { year: `${YEAR}(?:\\D{1,3}${YEAR})*`, session: `${YEAR}[-/]\\d\\d`, date: `${DAY}([./-])${MONTH}\\1${YEAR}|${MONTH}([./-])${DAY}\\2${YEAR}|${YEAR}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\\d|3[01])`, round: `${R}-${R}` };
const HOUR = "(?:[01]?\\d|2[0-4])", V = "(?:[12]\\d\\d|[1-9]\\d?)";
const FEW = new RegExp(`^(?:${HOUR}[.:][0-5]\\d-${HOUR}[.:][0-5]\\d|${HOUR}-${HOUR}|${DAY}[.]${MONTH}[.]\\d\\d|(?:1[0-5]\\d|[1-9]\\d?):${V}(?:-${V})?|\\d{1,3}(?:,000)+|[1-9]\\d?,\\d\\d0,000|[1-9]\\d?,\\d\\d,\\d00)$`, "u");
const kindsOf = (kinds) => new RegExp(`^(?:${kinds.map((one) => FREE[one]).join("|")})$`, "u");

/** The cut with the fewest counted digits, or null: at most 6 plain digits and 9 with the short honest things. */
function write(digits, free) {
  const best = new Map([["0|0|0", ""]]);
  const at = Array.from({ length: digits.length + 1 }, () => new Map());
  at[0] = best;
  for (let i = 0; i < digits.length; i += 1) for (const [key, text] of at[i]) {
    const [rest, doubt] = key.split("|").map(Number);
    const put = (n, r, d, part) => { if (r <= 6 && d <= 9) { const k = `${r}|${d}|0`; if (!at[i + n].has(k)) at[i + n].set(k, text === "" ? part : `${text}, ${part}`); } };
    for (const form of FORMS) {
      const n = size(form);
      if (i + n > digits.length) continue;
      const part = fill(form, digits.slice(i, i + n));
      if (free !== null && free.test(part)) put(n, rest, doubt, part);
      else if (FEW.test(part)) put(n, rest, doubt + n, part);
    }
    for (let n = 1; n <= 6 && i + n <= digits.length; n += 1) put(n, rest + n, doubt + n, digits.slice(i, i + n));
  }
  return [...at[digits.length].values()];
}

const random = (n) => Array.from({ length: n }, () => Math.floor(Math.random() * 10)).join("");
const SHAPES = { "03 + 9 (Pakistan, 11)": () => `03${random(9)}`, "10 digits, 6-9 first (India)": () => `${6 + Math.floor(Math.random() * 4)}${random(9)}`, "923 + 9 (12)": () => `923${random(9)}`, "05 + 8 (UAE, Saudi, 10)": () => `05${random(8)}`,
  "9 digits (without the 0)": () => `5${random(8)}`, "8 digits": () => `8${random(7)}` };
const TRIES = Number(process.argv[2] ?? 1500);
for (const [name, make] of Object.entries(SHAPES)) {
  for (const kinds of [[], ["year"], ["session"], ["date"], ["round"], ["year", "session", "date", "round"]]) {
    const passing = Object.fromEntries(commits.map((one) => [one, 0]));
    let example = "";
    for (let i = 0; i < TRIES; i += 1) {
      const digits = make();
      const texts = write(digits, kinds.length === 0 ? null : kindsOf(kinds));
      for (const one of commits) {
        const text = texts.find((candidate) => rules[one](candidate) === null);
        if (text !== undefined) { passing[one] += 1; if (one === "52d340eb") example = `${digits}: ${text}`; }
      }
    }
    console.log(`${name.padEnd(30)} free: ${(kinds.join("+") || "none").padEnd(24)} ${commits.map((one) => `${one} ${(100 * passing[one] / TRIES).toFixed(1)}%`).join("  ")}  ${example}`);
  }
}
