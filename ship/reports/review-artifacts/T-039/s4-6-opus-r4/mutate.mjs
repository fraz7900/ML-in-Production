// Runs the author's tests against changed copies of the program (or, for "STALL", a test file in which the computer is
// busy for a moment). Usage: mutate.mjs <part 0|1> : each part runs its half one after the other.
import { execFile } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { loadavg } from "node:os";

const root = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/";
const scripts = `${root}projects/yaarian/scripts/`;
const program = readFileSync(`${scripts}phone-test-delay.ts`, "utf8");
const test = readFileSync(`${scripts}phone-test-delay.test.ts`, "utf8");
const block = (ms) => `{ const until = performance.now() + ${ms}; while (performance.now() < until); }\n`;
const P = "program", T = "test";
const mutants = [
  ["unchanged", P, "", ""],
  ["old bookings stay in front (double count)", P, "link.freeAt = shared.holdUntil + shared.holdDelayMs;", "link.freeAt = Math.max(link.freeAt, shared.holdUntil + shared.holdDelayMs);"],
  ["settings changed during a hold are not taken", P, "if (now < shared.holdUntil) interrupted(now);", ""],
  ["rebooked at the rate of the first booking", P, "    link.freeAt += rate === null ? 0 : (turn.bytes / rate) * 1000;", "    link.freeAt += (turn as unknown as { ms: number }).ms;"],
  ["a cut-off gives nothing back", P, "if (booked && performance.now() < shared.holdUntil) rebook(link, shared);", ""],
  ["the timer is not set anew", P, "    turn.wake();\n", ""],
  ["the delay is left out when rebooking", P, "link.freeAt = shared.holdUntil + shared.holdDelayMs;", "link.freeAt = shared.holdUntil;"],
  ["waiting bytes keep their old delay", P, "head.sentAt < shared.holdUntil ? shared.holdDelayMs : head.delayMs", "head.delayMs"],
  ["the handshake is not started again", P, "if (connection.establishedAt > now) {", "if (false) {"],
  ["only the way up is rebooked", P, "of shared.links) rebook", "of [shared.links[0]]) rebook"],
  ["STALL 25 ms between connecting and the hold (raised delay test)", T, "    const last = received(far, 1);\n    running.hold(0.2);", `    const last = received(far, 1);\n    ${block(25)}    running.hold(0.2);`],
  ["STALL 45 ms before the hold (count once test)", T, "    await sleep(10);\n    const end = performance.now() + 20;\n    running.hold(0.02);\n    between(Math.max(", `    await sleep(10);\n    ${block(45)}    await sleep(1);\n    const end = performance.now() + 20;\n    running.hold(0.02);\n    between(Math.max(`],
];
const part = Number(process.argv[2]);
for (const [i, [name, where, from, to]] of mutants.entries()) {
  if (i % 2 !== part) continue;
  const source = where === P ? program : test;
  let text = source.replace(from, () => to);
  if (from && text === source) throw new Error(`not found: ${name}`);
  if (name.startsWith("rebooked at")) text = text.replace("turn = { bytes, endsAt: link.freeAt, wake };", "turn = { bytes, endsAt: link.freeAt, wake, ms: (bytes / rate) * 1000 } as Turn;");
  const dir = `${root}data/s4-6-opus-r4/m${i}/`;
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}package.json`, '{"type":"module"}');
  writeFileSync(`${dir}phone-test-delay.ts`, where === P ? text : program);
  writeFileSync(`${dir}phone-test-delay.test.ts`, where === T ? text : test);
  await new Promise((done) => {
    const start = Date.now();
    execFile(`${root}projects/yaarian/node_modules/.bin/tsx`, ["--test", `${dir}phone-test-delay.test.ts`], { timeout: 60_000 }, (error, out) => {
      const failed = [...new Set([...out.matchAll(/^\s*(?:✖|not ok \d+ -) (.+?)(?: \([\d.]+ms\))?$/gm)].map((m) => m[1]))].filter((x) => !/failing tests|phone-test-delay/.test(x));
      const why = [...new Set([...out.matchAll(/(-?\d+ ms is not within [\d.]+)/g)].map((m) => m[1]))];
      console.log(`${name}: ${error ? "RED" : "green"} ${failed.join(" | ")} ${why.join(", ")} (${((Date.now() - start) / 1000).toFixed(0)} s, load ${loadavg()[0].toFixed(1)})`);
      done();
    });
  });
}
