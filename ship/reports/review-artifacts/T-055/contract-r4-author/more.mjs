import { bioProblem, tidyBio } from "../../projects/yaarian/packages/shared/dist/index.js";
import { readFileSync } from "node:fs";
const fine = [
  "Works in I.T. Community nurse", "Lives in N.Y. Coming from Lahore", "Dad of 2.Coffee first", "Bed at 22.30.", "Score 3:2, 4:1, 2:2", "Psalm 23:1-6, John 3:16",
  "M.A. English, B.Ed", "B.Com, M.Com, CA", "Ph.D/teacher", "He/him. Loves tea/coffee", "2 sons (2015, 2019-20), 1 daughter", "Cafe: add 1 sugar", "Ratio 1:2:3:4",
  "I love tea.it is good", "Chai is life.Be happy always", "Open 9-5, closed 12-1", "Batch 2019-2023, 2025-27", "Fan of 90s music, 80s films, 70s cars", "4x4, 1990-95",
  "Runs 5 km, 10 km, 21.1 km", "Lost 1,200,000 steps ago", "Beta 2.0.1.0 tester", "Face::value", "Time 10:30:15 PM", "₹500 for 2 teas", "★ 3 kids ★ 2 cats ★",
  "Mum. Net worth: 3 cats", "I like maths. Organic food too", "Ready. Set. Go. Io non parlo", "I.Com 2015-17, B.Com 2017-19, 2 kids",
];
const bad = [
  "0300-12-34567", "+92 300 1234567", "00923001234567", "0300/1234567", "call: 0300●1234567", "http://a.b", "10.0.0.1:8080", "::ffff:192.0.2.1", "[2001:db8::1]", "mail me@home.pk",
  "x.com", "insta.com/abc", "wa.me/923001234567", "youtube.com/@abc", "discord.gg/abc", "chai .com", "chai.co.uk", "Snap.Me", "bit.ly/3abc", "٠٣٠٠١٢٣٤٥٦٧",
];
for (const text of fine) if (bioProblem(tidyBio(text)) !== null) console.log("REFUSED", text, bioProblem(tidyBio(text)));
for (const text of bad) if (bioProblem(tidyBio(text)) !== "contact") console.log("TAKEN", text);
let signs = 0;
const taken = [];
for (let code = 0; code <= 0x10ffff; code += 1) {
  const sign = String.fromCodePoint(code);
  if (!/[\p{P}\p{Sc}\p{Sm}\p{Sk}]/u.test(sign)) continue;
  signs += 1;
  if (bioProblem(tidyBio(`0300${sign}123${sign}4567`)) !== "contact") taken.push(code.toString(16));
}
console.log("signs", signs, "taken", taken);
console.log(readFileSync(new URL(import.meta.url), "utf8").length > 0 ? "done" : "");
