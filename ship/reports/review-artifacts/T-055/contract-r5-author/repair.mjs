// A possible repair of 231: hours and short dates are taken out only while they and the rest stay below ten digits.
import { writeFileSync } from "node:fs";
import { source } from "./load.mjs";
const old = "return rest.reduce((sum, part) => sum + countDigits(part), 0) >= PHONE_DIGITS;";
const text = source("6f0716cc");
if (text.split(old).length !== 2) throw new Error("does not fit");
const file = new URL("./bio-repair.mjs", import.meta.url);
writeFileSync(file, text.replace(old, `const small = run.split(NEXT_THING).filter((part) => !rest.includes(part) && /^\\d\\d?\\D/u.test(part) && !new RegExp(YEAR + "$", "u").test(part));
    const count = (parts) => parts.reduce((sum, part) => sum + countDigits(part), 0);
    return count(rest) >= PHONE_DIGITS || (small.length > 0 && count([...rest, ...small]) >= 10);`));
const { bioProblem } = await import(file);
const show = (one) => (bioProblem(one) ?? "ok").padEnd(8) + one;
for (const one of ["Work 9-5, 24/7, 365 days", "Free 9-5, 10-12, 6-9", "Free 09-17, 20-22, 7 days", "Born 12.05.90, 3 kids", "Tennis 6-4, 6-7, 7-6, 6-3", "9-5, 5-9, 24/7", "Batch 2019-23, 3 kids",
  "Free 10-12, 14-16, 18-20", "0-3, 0-0, 1-2, 3-4, 5-6, 7", "0300 12, 3-4, 5-6, 7-8", "0300, 12-3, 4-5, 6-7", "03.01.23, 4.5.67"]) console.log(show(one));
let pass = 0;
for (let i = 0; i < 20000; i += 1) {
  const digits = `03${String(Math.floor(Math.random() * 1e9)).padStart(9, "0")}`;
  if (bioProblem(digits.match(/../gu).map((two) => two.split("").join("-")).join(", ") + `, ${digits[10]}`) === null) pass += 1;
}
console.log(`pairs that pass: ${pass}/20000`);
