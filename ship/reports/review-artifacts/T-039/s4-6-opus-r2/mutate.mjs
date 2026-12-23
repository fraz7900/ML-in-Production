// Review probe (T-039 S4.6, Opus R2): does the slice's test fail when a line is changed? Copies only, under data/.
// Usage: node mutate.mjs <first> <step>   (e.g. 0 4: numbers 0, 4, 8, ...)
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const project = join(here, "../../projects/yaarian");
const source = readFileSync(join(project, "scripts/phone-test-delay.ts"), "utf8");
const test = readFileSync(join(project, "scripts/phone-test-delay.test.ts"), "utf8");

const mutations = [
  ["none (control)", "", ""],
  ["566: delays add up", "queue.push({ sentAt: performance.now(),", "queue.push({ sentAt: queue.length ? queue.at(-1).sentAt + shared.settings.delayMsPerDirection : performance.now(),"],
  ["562: hold runs beside the delay", "Math.max(head.sentAt, shared.holdUntil, notBefore()) + head.delayMs", "Math.max(Math.max(head.sentAt, notBefore()) + head.delayMs, shared.holdUntil)"],
  ["562: unfinished handshake not started again", "if (connection.establishedAt > now) connection.establishedAt =", "if (connection.establishedAt < 0) connection.establishedAt ="],
  ["562: new connection in a hold has a free handshake", "Math.max(performance.now(), shared.holdUntil) + handshakeMs", "performance.now() + handshakeMs"],
  ["563: piece written before its time", "if (turn.endsAt > now) return wait(turn.endsAt - now);", "if (turn.endsAt - (turn.bytes / rate) * 1000 > now) return wait(turn.endsAt - (turn.bytes / rate) * 1000 - now);"],
  ["561: each connection its own rate", "carry(near, far, shared.links[0],", "carry(near, far, { freeAt: 0 },"],
  ["564: a turn is the whole piece", "Math.min(size, Math.max(1, Math.floor(rate / PIECES_PER_SECOND)))", "size"],
  ["565: near keeps small writes back", "near.setNoDelay(true);", ""],
  ["565: far keeps small writes back", "far.setNoDelay(true);", ""],
  ["both directions share one limit", "carry(far, near, shared.links[1],", "carry(far, near, shared.links[0],"],
  ["the way back has no limit", "carry(far, near, shared.links[1],", "carry(far, near, { freeAt: -1e12 },"],
  ["turn kept when a hold begins", "turn = undefined; // a hold has begun: book again afterwards", ""],
  ["second hold never allowed", "check(now >= shared.holdUntil,", "check(shared.holdUntil === 0,"],
  ["hold inside a hold allowed", "check(now >= shared.holdUntil,", "check(true || now,"],
  ["never pause the sender", "if (queuedBytes >= shared.maxBufferedBytes) source.pause();", ""],
  ["never resume the sender", "if (queuedBytes < shared.maxBufferedBytes) source.resume();", ""],
  ["reset becomes a clean close", "socket.resetAndDestroy();", "socket.destroy();"],
  ["timer kept after stop", "    clearTimeout(timer);\n", ""],
  ["one clean close drops the other end", "if (--open > 0) return;", "--open;"],
];

const [first, step] = process.argv.slice(2).map(Number);
for (let i = first; i < mutations.length; i += step) {
  const [name, from, to] = mutations[i];
  if (from && source.split(from).length !== 2) { console.log(`${name}: PATTERN NOT FOUND ONCE`); continue; }
  const dir = join(here, "mut", String(i));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "package.json"), '{ "type": "module" }\n');
  writeFileSync(join(dir, "phone-test-delay.ts"), from ? source.replace(from, () => to) : source);
  writeFileSync(join(dir, "phone-test-delay.test.ts"), test);
  const run = spawnSync(join(project, "node_modules/.bin/tsx"), ["--test", "--test-force-exit", join(dir, "phone-test-delay.test.ts")], { encoding: "utf8", timeout: 40_000 });
  const failed = [...new Set([...run.stdout.matchAll(/^\s+✖ (.+?) \(/gm)].map((m) => m[1]))];
  console.log(`${name}: ${failed.length ? "CAUGHT by " + failed.join(" | ") : run.status === 0 ? "SURVIVES" : `status ${run.status} ${run.signal ?? ""}`}`);
}
