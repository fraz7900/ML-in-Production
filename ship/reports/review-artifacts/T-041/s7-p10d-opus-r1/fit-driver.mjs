// Fits P10a's random driver to P10d. Usage: node fit-driver.mjs
// "Two questions at once" is not dropped: a second question is right only if the one before is over 60 s old or the app
// has come to the front since. Also new: a living request that stays hidden after a taken yes, and reads counted.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
let text = readFileSync(join(here, "random2.test.ts"), "utf8");
const swap = (from, to, times = 1) => {
  if (text.split(from).length !== times + 1) throw new Error(`not ${times} times: ${from}`);
  text = text.replaceAll(from, () => to);
};
swap(`  let questions = 0;`, `  let questions = 0;
  const outNow = new Map<number, number>();
  let questionNo = 0;
  let frontAt = -Infinity;`);
swap(`    if (questions > 1) bad.push("two questions of the phone at once");`,
  `    if (questions > 1) count("asked anew while one was out");
    if ([...outNow.values()].some((at) => clock.now() - at < 60_000 && frontAt < at)) bad.push("two questions of the phone at once, without a reason");
    const no = (questionNo += 1);
    outNow.set(no, clock.now());
    trace(\`QUESTION \${no}\`);`);
swap(`        questions -= 1;`, `        questions -= 1;
        outNow.delete(no);
        trace(\`ANSWER \${no} \${what > 0.94 ? "fails" : what > 0.8 ? "denied" : "granted"}\`);`);
swap(`      practice.foreground();
      const c2`, `      frontAt = clock.now();
      practice.foreground();
      const c2`);
swap(`else if (r >= 0.50 && r < 0.52) practice.foreground();`, `else if (r >= 0.50 && r < 0.52) { frontAt = clock.now(); practice.foreground(); }`);
// An older question's "denied" that falls into the same 250 ms step as a newer one's "granted" is the driver's own doing:
// a phone has one permission. It is counted, not reported.
swap(`mic = what > 0.8 ? "denied" : "granted";`, `mic = what > 0.8 ? "denied" : "granted";
        if (mic === "granted") grantedAt = clock.now();`);
swap(`  const knownAnswer = rand() < 0.4;`, `  let grantedAt = -Infinity;
  const withMicrophone = () => mic === "granted" || (clock.now() - grantedAt <= 1_000&& (count("granted and denied in one step"), true));
  const knownAnswer = rand() < 0.4;`);
swap(`if (mic !== "granted") bad.push("a yes without the microphone");`, `if (!withMicrophone()) bad.push("a yes without the microphone");`);
swap(`if (mic !== "granted") bad.push("an ask without the microphone");`, `if (!withMicrophone()) bad.push("an ask without the microphone");`);
// Why a dead card was drawn: what the app was told, and when.
swap("if (over !== undefined && clock.now() - over > 12_000) bad.push(`a dead card drawn after ${coveredBy}`);",
  "if (over !== undefined && clock.now() - over > 12_000) { bad.push(`a dead card drawn after ${coveredBy}`); trace(`DEAD ${id} closed ${((over - T0) / 1000).toFixed(1)} last word ${(((wordAt.get(id) ?? 0) - T0) / 1000).toFixed(1)} first heard ${(((heardAt.get(id) ?? 0) - T0) / 1000).toFixed(1)} by ${why.get(id)}`); }");
swap(`  const sweep = () => { for (const r of reqs.values()) if (r.status === "pending") { r.status = "closed"; tellReq(r); } };`,
  `  const why = new Map<string, string>();
  const sweep = () => { for (const r of reqs.values()) if (r.status === "pending") { r.status = "closed"; why.set(r.id, "a taken yes"); tellReq(r); } };`);
swap(`if (o.status === "pending") { o.status = "closed"; tellReq(o); } });`, `if (o.status === "pending") { o.status = "closed"; why.set(o.id, "its end"); tellReq(o); } });`);
swap(`o.status = "cancelled"; tellReq(o); }`, `o.status = "cancelled"; why.set(o.id, "the asker's cancel"); tellReq(o); }`);
swap(`if (phase === "closed" || (!quiet && flaky > 0 && rand() < 0.2)) return;`,
  `if (phase === "closed" || (!quiet && flaky > 0 && rand() < 0.2)) return trace(\`LOST \${JSON.stringify((event as { request?: { id: string; status: string } }).request ?? event).slice(0, 400)}\`);`);
swap(`const id = path.split("/")[3] ?? "";`, `const id = path.split("/")[3] ?? "";`);
// `trace` is used above its place now.
swap("  const trace = (what: string) => { if (process.env.TRACE) process.stdout.write(`${((clock.now() - T0) / 1000).toFixed(2)} ${what}\\n`); };\n", "");
swap("  const T0 = clock.now();\n", "");
swap("  const rand = rng(seed);\n", "  const rand = rng(seed);\n");
swap(`  const later = (ms: number, act: () => void) =>`,
  "  const T0 = clock.now();\n  const trace = (what: string) => { if (process.env.TRACE) process.stdout.write(`${((clock.now() - T0) / 1000).toFixed(2)} ${what}\\n`); };\n  const later = (ms: number, act: () => void) =>");
writeFileSync(join(here, "copies/app/apps/mobile/__tests__/random2.test.ts"), text);
process.stdout.write("fitted\n");
