// For each missed fault of bio.ts: a text that is judged otherwise with the fault, or none found. Then one idea for 261.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { FAULTS } from "./fault-list.mjs";
import { load } from "./load.mjs";
const now = await load("52d340eb");
const raw = execFileSync("git", ["show", "52d340eb:projects/yaarian/packages/shared/src/bio.ts"], { encoding: "utf8" });
const build = async (name, old, fresh) => {
  if (raw.split(old).length !== 2) throw new Error(`${name} does not fit once`);
  const text = raw.replace(old, () => fresh);
  const file = new URL(`./bio-fault-${name}.mjs`, import.meta.url);
  writeFileSync(file, stripTypeScriptTypes(text.slice(0, text.indexOf("/** A bio as it is written")).replace('import { z } from "zod";', "")));
  return (await import(file)).bioProblem;
};
const TEXTS = ["1990-2010, 9-5, 24/7, 2 kids", "Teacher 2010-2015, 9-5, 24/7, 365 days", "2010 ........ 2015, 2 kids", "2019\u201323, 3 kids", "2019\u201423, 3 kids", "2019.23, 3 kids", "2019 23, 0300 12", "Born 12.05-1990, 3 kids", "12/05.1990, 0300 12",
  "Open 10:00-13:00, 15:00-19:00", "Open 10:15-13:45, 15:15-19:45", "Open 08.30-12.30, 13.30-17.30", "03:01-12:34, 5-6, 7", "03:00-12:34, 56-7", "03:00-12:34, 567", "0300, 12:34-5:43, 21", "Open 10:12-13:47, 2 cats", "Up 6:12-7:47, 9-5",
  "30-45, 2 cats, 1 dog, 90", "55-60, 12 kg, 34", "Free 09-17, 20-22", "Free 22-24, 20-22, 7", "Free 01-02, 2 kids, 12", "Free 20-24, 7 days, 12",
  "Verse 300:123, 45", "999:12, 34", "160:12, 34", "Psalm 119:105, 2 kids", "Psalm 119:10-15", "Psalm 119:105-112", "2:300-999", "3:001-234", "2:900-901",
  "12,34,567", "10,12,345 steps", "12,50,000 steps", "1,25,500 steps", "10,00,500 rupees", "300123400", "3001234500", "1234500 steps", "923001234500", "0300 12, 3001234500",
  ".192.0.2.1", "...192.0.2.1", "a:x1:2001:db8::1", "ip:my:2001:db8::1", "my:ip:2001:db8::1", "2001:db8::1:port:ip", "2001:db8::1:http:x"];
const show = (one) => one ?? "ok";
const MISSED = ["yearsFar", "sessionAnySign", "sessionDash", "dateSame", "roundGone", "roundAny", "roundTen", "roundOneSide", "minutesGone", "hoursAny", "hoursNoZero", "hoursTo23", "verseChapterAny", "verseChapterTwo", "verseAny", "lakhAny", "lakhZeros", "roundNumberMany", "countHonestToo", "v4PointStart", "v6BeforeOne", "v6AfterOne"];
const shapes = ["03", "92", ""];
for (const name of MISSED) {
  const [, old, fresh] = FAULTS[name];
  const bad = await build(name, old, fresh);
  const found = TEXTS.filter((text) => bad(text) !== now.bioProblem(text)).map((text) => `${JSON.stringify(text)} ${show(now.bioProblem(text))} -> ${show(bad(text))}`);
  console.log(`${name.padEnd(16)} ${found.slice(0, 3).join(" | ") || "no text found"}`);
}

// The idea: numbers in whole thousands carry almost no digit of their choice, so they need not count.
const idea = await build("idea", "  `${ROUND_HOUR}\\\\s?${DASH}\\\\s?${ROUND_HOUR}`,\n", "  `${ROUND_HOUR}\\\\s?${DASH}\\\\s?${ROUND_HOUR}`,\n  \"[1-9]\\\\d{0,2}(?:[,\\\\u060c\\\\u066c]000)+\",\n");
for (const text of ["Rs 10,000, 20,000, 50,000", "Ran 5,000, 10,000, 21,000 m", "1,000,000, 2,000,000, 3,000,000", "10,000, 0-3, 0-0, 1-2, 3-4, 5-6", "0300, 12-3, 4-5, 6-7", "3,000, 12,000, 34,000, 56,000, 7"]) console.log(`idea: ${show(now.bioProblem(text)).padEnd(8)}-> ${show(idea(text)).padEnd(8)}${text}`);
let [had, passed] = [0, 0];
for (let i = 0; i < 200000; i += 1) { const digits = `03${String(Math.floor(Math.random() * 1e9)).padStart(9, "0")}`; if (/[1-9]\d{0,2}000/u.test(digits)) had += 1; else passed += 1; }
console.log(`idea: ${(100 * had / (had + passed)).toFixed(2)} % of mobile numbers have such a group in them at all`);
