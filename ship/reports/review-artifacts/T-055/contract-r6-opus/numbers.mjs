// Which phone numbers can be written so that they pass? Every digit in its order; first with NO digit added, then with zeros added.
// After numbers.mjs of round 5, with the forms of this delta (whole thousands that do not count, 1,00,00,000, 1 500 000).
import { load } from "./load.mjs";
const commits = ["52d340eb", "4967cfd0"];
const rules = Object.fromEntries(await Promise.all(commits.map(async (one) => [one, (await load(one)).bioProblem])));
const FORMS = ["d-d", "d-dd", "dd-d", "dd-dd", "d.dd-d.dd", "d.dd-dd.dd", "dd.dd-d.dd", "dd.dd-dd.dd", "dddd", "dddd-dd", "dddd dddd", "dddd-dddd",
  "d.d.dd", "d.dd.dd", "dd.d.dd", "dd.dd.dd", "d.d.dddd", "dd.d.dddd", "d.dd.dddd", "dd.dd.dddd", "dddd-dd-dd", "d:d", "d:dd", "dd:d", "dd:dd", "ddd:d", "ddd:dd", "ddd:ddd", "d:ddd",
  "dd:ddd", "d:d-d", "d:dd-dd", "dd:dd-dd", "d:ddd-ddd", "dd:ddd-ddd", "ddd:ddd-ddd", "d,ddd", "dd,ddd", "ddd,ddd", "d,ddd,ddd", "dd,ddd,ddd", "ddd,ddd,ddd", "d,ddd,ddd,ddd", "d,dd,ddd", "dd,dd,ddd", "d,dd,dd,ddd", "dd,dd,dd,ddd",
  "d ddd ddd", "dd ddd ddd", "ddd ddd ddd", "ddddddd", "dddddddd", "ddddddddd"];
const size = (form) => form.split("d").length - 1;
const fill = (form, digits) => { let at = 0; return form.replace(/d/gu, () => digits[at++]); };
const YEAR = "(?:19|20)\\d\\d", DAY = "(?:0?[1-9]|[12]\\d|3[01])", MONTH = "(?:0?[1-9]|1[0-2])", R = "(?:[01]?\\d|2[0-4])[.:][0-5][05]";
const FREE = { year: `${YEAR}(?:\\D{1,3}${YEAR})*`, session: `${YEAR}[-/]\\d\\d`, date: `${DAY}[.]${MONTH}[.]${YEAR}|${MONTH}[.]${DAY}[.]${YEAR}|${YEAR}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\\d|3[01])`, round: `${R}-${R}`, thousand: "[1-9]\\d{0,2}(?:,000)+" };
const HOUR = "(?:[01]?\\d|2[0-4])", V = "(?:[12]\\d\\d|[1-9]\\d?)";
const FEW = new RegExp(`^(?:${HOUR}[.:][0-5]\\d-${HOUR}[.:][0-5]\\d|${HOUR}-${HOUR}|${DAY}[.]${MONTH}[.]\\d\\d|(?:1[0-5]\\d|[1-9]\\d?):${V}(?:-${V})?|[1-9]\\d{0,2}(?:[\\s.]000)+|[1-9]\\d?([\\s.,])\\d\\d0\\1(?:000)|[1-9]\\d?(?:,\\d\\d){1,2},\\d00|[1-9]\\d{0,2}0{4,6})$`, "u");
const kindsOf = (kinds) => new RegExp(`^(?:${kinds.map((one) => FREE[one]).join("|")})$`, "u");
function write(digits, free) {
  const at = Array.from({ length: digits.length + 1 }, () => new Map());
  at[0].set("0|0", "");
  for (let i = 0; i < digits.length; i += 1) for (const [key, text] of at[i]) {
    const [rest, doubt] = key.split("|").map(Number);
    const put = (n, r, d, part) => { if (r <= 6 && d <= 9 && !at[i + n].has(`${r}|${d}`)) at[i + n].set(`${r}|${d}`, text === "" ? part : `${text}, ${part}`); };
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
  "9 digits (without the 0)": () => `5${random(8)}` };
const TRIES = Number(process.argv[2] ?? 3000);
const ALL = ["year", "session", "date", "round"];
for (const [name, make] of Object.entries(SHAPES)) for (const kinds of [[], ["thousand"], ALL, [...ALL, "thousand"]]) {
  const passing = Object.fromEntries(commits.map((one) => [one, 0]));
  let example = "";
  for (let i = 0; i < TRIES; i += 1) {
    const digits = make();
    const texts = write(digits, kinds.length === 0 ? null : kindsOf(kinds));
    for (const one of commits) {
      const text = texts.find((candidate) => rules[one](candidate) === null);
      if (text !== undefined) { passing[one] += 1; if (one === commits[1]) example = `${digits}: ${text}`; }
    }
  }
  console.log(`${name.padEnd(29)} free: ${(kinds.join("+") || "none").padEnd(34)} ${commits.map((one) => `${one} ${(100 * passing[one] / TRIES).toFixed(2)}%`).join("  ")}  ${example}`);
}

// Zeros or the digits of a century added: is every number writable, before and now?
const thousands = (digits) => {
  const parts = [];
  let at = 0;
  let plain = 0;
  while (at < digits.length) {
    if (digits[at] === "0") { parts.push("0"); at += 1; plain += 1; continue; }
    parts.push(`${digits.slice(at, at + 3)},000`);
    at += 3;
  }
  return parts.join(", ");
};
const years = (digits) => (digits.match(/..?/gu) ?? []).map((two) => (two.length === 2 ? `20${two}` : two)).join(", ");
for (const [name, form] of [["groups as thousands", thousands], ["pairs as years", years]]) {
  const passing = Object.fromEntries(commits.map((one) => [one, 0]));
  let example = "";
  for (let i = 0; i < TRIES; i += 1) {
    const text = form(`03${random(9)}`);
    example = text;
    for (const one of commits) if (rules[one](text) === null) passing[one] += 1;
  }
  console.log(`digits added, ${name.padEnd(20)} ${commits.map((one) => `${one} ${(100 * passing[one] / TRIES).toFixed(2)}%`).join("  ")}  ${example}`);
}
