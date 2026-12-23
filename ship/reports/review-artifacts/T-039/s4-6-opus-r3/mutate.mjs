// Runs the author's test file against changed copies in this folder, two at a time. Usage: mutate.mjs
import { execFile } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { loadavg } from "node:os";

const root = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/";
const scripts = `${root}projects/yaarian/scripts/`;
const program = readFileSync(`${scripts}phone-test-delay.ts`, "utf8");
const test = readFileSync(`${scripts}phone-test-delay.test.ts`, "utf8");
const mutants = [
  ["unchanged", "", ""],
  ["no rebooking at a hold", "for (const link of shared.links) rebook(link, shared.holdUntil);", ""],
  ["only the way up is rebooked", "of shared.links) rebook", "of [shared.links[0]]) rebook"],
  ["only the way down is rebooked", "of shared.links) rebook", "of [shared.links[1]]) rebook"],
  ["delay left out when rebooking", "holdUntil + turn.delayMs", "holdUntil"],
  ["all pieces rebooked at the same time", "link.freeAt = Math.max(link.freeAt, holdUntil + turn.delayMs) + turn.ms;\n    turn.endsAt = link.freeAt;", "turn.endsAt = holdUntil + turn.delayMs + turn.ms;"],
  ["old bookings stay in front", "  link.freeAt = holdUntil;\n", "  link.freeAt = Math.max(link.freeAt, holdUntil);\n"],
  ["a gone connection stays booked", "    clearTimeout(timer);\n    release();", "    clearTimeout(timer);"],
  ["a sent piece stays booked", "if (turn) link.booked.delete(turn);", ""],
  ["583: caller's ports read again", "for (const { listenPort, targetPort } of pairs) {\n      const server", "for (const { listenPort, targetPort } of ports) {\n      const server"],
];
const runOne = ([name, from, to], i) => new Promise((done) => {
  const text = program.replace(from, () => to);
  if (from && text === program) throw new Error(`not found: ${name}`);
  const dir = `${root}data/s4-6-opus-r3/m${i}/`;
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}package.json`, '{"type":"module"}');
  writeFileSync(`${dir}phone-test-delay.ts`, text);
  writeFileSync(`${dir}phone-test-delay.test.ts`, test);
  execFile(`${root}projects/yaarian/node_modules/.bin/tsx`, ["--test", `${dir}phone-test-delay.test.ts`], { timeout: 50_000 }, (error, out) => {
    const failed = [...new Set([...out.matchAll(/^\s*(?:✖|not ok \d+ -) (.+?)(?: \([\d.]+ms\))?$/gm)].map((m) => m[1]))].filter((x) => !/failing tests|phone-test-delay/.test(x));
    console.log(`${name}: ${error ? "RED" : "green"} ${failed.join(" | ")} (load ${loadavg()[0].toFixed(1)})`);
    done();
  });
});
const queue = mutants.map((m, i) => [m, i]);
const worker = async () => { for (let job = queue.shift(); job; job = queue.shift()) await runOne(...job); };
await Promise.all([worker(), worker()]);
