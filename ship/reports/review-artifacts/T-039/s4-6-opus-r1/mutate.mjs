// Review probe (T-039 S4.6, Opus R1): does the slice's test fail when a line is changed? Copies only, under data/.
// Usage: node mutate.mjs <0|1>   (which half; one worker each)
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
  ["handshake costs nothing", "handshakeFrom + 2 * ms", "handshakeFrom"],
  ["never pause the sender", "if (queuedBytes >= shared.maxBufferedBytes) source.pause();", ""],
  ["never resume the sender", "if (queuedBytes < shared.maxBufferedBytes) source.resume();", ""],
  ["hold ignored", "Math.max(head.due, shared.holdUntil,", "Math.max(head.due,"],
  ["rate counted per connection", "join(near, targetPort, links,", "join(near, targetPort, [{ freeAt: 0 }, { freeAt: 0 }],"],
  ["rate limit ignored", "if (rate !== null) link.freeAt =", "if (rate === -1) link.freeAt ="],
  ["end not passed on", "        sink.end();\n", ""],
  ["reset becomes a clean close", "socket.resetAndDestroy();", "socket.destroy();"],
  ["timer kept after stop", "    clearTimeout(timer);\n", ""],
  ["close leaves connections", "for (const drop of connections) drop();", ""],
  ["address check gone", "check(listenHost === LOOPBACK && targetHost === LOOPBACK,", "check(true,"],
  ["drain ignored", "if (!more) {", "if (!more && queuedBytes < 0) {"],
  ["delays add up piece by piece", "queue.push({ due: sentAt + ms, data });", "queue.push({ due: Math.max(sentAt, queue.at(-1)?.due ?? 0) + ms, data });"],
  ["connection not forgotten", "      gone();\n", ""],
  ["one clean close drops the other end", "if (--open > 0) return;", "--open;"],
  ["delay twice as short", "{ delayMsPerDirection: ms / 2 }", "{ delayMsPerDirection: ms / 4 }"],
];

const half = Number(process.argv[2]);
mutations.forEach(([name, from, to], i) => {
  if (i % 2 !== half) return;
  if (from && source.split(from).length !== 2) return console.log(`${name}: PATTERN NOT FOUND ONCE`);
  const dir = join(here, "mut", String(i));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "package.json"), '{ "type": "module" }\n');
  writeFileSync(join(dir, "phone-test-delay.ts"), from ? source.replace(from, () => to) : source);
  writeFileSync(join(dir, "phone-test-delay.test.ts"), test);
  const run = spawnSync(join(project, "node_modules/.bin/tsx"), ["--test", "--test-force-exit", join(dir, "phone-test-delay.test.ts")], { encoding: "utf8", timeout: 40_000 });
  const failed = [...new Set([...run.stdout.matchAll(/^\s+✖ (.+?) \(/gm)].map((m) => m[1]))];
  console.log(`${name}: ${failed.length ? "CAUGHT by " + failed.join(" | ") : run.status === 0 ? "SURVIVES" : `status ${run.status} ${run.signal ?? ""}`}`);
});
