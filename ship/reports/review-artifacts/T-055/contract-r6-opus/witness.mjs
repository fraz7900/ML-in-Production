// For each fault that the tests miss: a text whose answer it changes, from a list and from random texts.
import { writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { stripTypeScriptTypes } from "node:module";
import { FAULTS } from "./fault-list.mjs";
import { load } from "./load.mjs";
const head = await load("4967cfd0");
const MISSED = `v6FrontColon v6FrontAlways v6BackAlways v6BackColon v6SevenGroups v6AnyGroup v6EightOrMore v6LongGroup tGone hostNoFront hostAnyLetter hostNoEnd ccGone imGone wholeZeroFirst wholeAnyDigits
wholeLongHead wholeWithPoint signsGone signsAnyDigits millionMixed millionAnyMiddle millionAnyEnd millionThreeFirst lakhMany lakhAnyEnd plainFive plainZeroFirst`.split(/\s+/u);
const LIST = ["Open::10:30", "ip::10:30", "Up at 10:30: tea", "1:2:3:4:5:6:7", "1:2:3:4:5:6:7:8:9", "2001:zz:db8::1", "10:30::tea::5", "12345::1", "1::12345", "T.me", "T.Me", "t.Me", "t.mE/x", "Team.Me and you", "I am.Me too", "calm.Me and tea",
  "a.Me and you", "J.Me too", "m.Mean", "T.Meena", "m.Men and boys", "Tiny.Cc/x", "Chai.Im/x", "030,000,000", "030,000, 200,000", "321,450, 678,900, 120,000", "321,450, 678,910", "0, 321,450, 678,900", "0321456,000", "3214567,000", "1.000, 2.000, 3.000", "10.000, 20.000, 50.000",
  "10 000, 20 000, 50 000", "300 000 000", "300.000.000", "100.000.000 views", "923 001 234 567", "923.001.234.567", "300 123 456", "12 340,000", "12,340.000", "12,345,000", "12 345 000", "12,340,100", "12 340 500", "123 450 000", "123,450,000", "98,76,54,32,100", "98,76,54,320",
  "12,34,560", "100000000 steps", "1000000000", "300000000", "0300000", "03000000", "030000000", "001000000"];
const PIECES = ["0", "1", "3", "9", "12", "45", "98", "000", "500", "00", "340", "120", ",", ".", " ", ", ", ":", "::", "a", "ip", "12345", "g", "m", "t", ".Me", ".me", "/x"];
let seed = 3;
const pick = (n) => (seed = (seed * 48271) % 2147483647) % n;
const RANDOM = Array.from({ length: 60_000 }, () => head.tidyBio(Array.from({ length: 2 + pick(9) }, () => PIECES[pick(PIECES.length)]).join("")));
const right = new Map([...LIST, ...RANDOM].map((text) => [text, head.bioProblem(text)]));
const text = execFileSync("git", ["show", "4967cfd0:projects/yaarian/packages/shared/src/bio.ts"], { encoding: "utf8" });
for (const name of MISSED) {
  const [, old, wrong] = FAULTS[name];
  const planted = text.replace(old, () => wrong);
  const code = stripTypeScriptTypes(planted.slice(0, planted.indexOf("/** A bio as it is written")).replace('import { z } from "zod";', ""));
  const file = new URL(`./fault-${name}.mjs`, import.meta.url);
  writeFileSync(file, code);
  const { bioProblem } = await import(file);
  const changed = [...right].filter(([one, answer]) => bioProblem(one) !== answer);
  const named = changed.filter(([one]) => LIST.includes(one));
  const show = (named.length > 0 ? named : changed).slice(0, 5).map(([one, answer]) => `${JSON.stringify(one)} must be ${answer === null ? "taken" : "refused"}`);
  console.log(`${name.padEnd(18)} ${String(changed.length).padStart(6)}  ${show.join("; ") || "no text found"}`);
}
