// Run from services/backend: node faults2.mjs <fault> <log name>. One fault, one run.
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";

const R = "src/files/receive.ts", P = "src/files/receive-parts.ts", APP = "src/app.ts";
const ADMIT = "const session = await admit(reply, () => requestSession(preAuth, request));";
const NO_ADMIT = "const session = await requestSession(preAuth, request);";
const HEAD = "const head = checkHead(request, kind, types);";
const PLACE = "const lease = socket.destroyed ? undefined : places.take(session.accountId);";
const SPEED = "got > times.bytesPerSecond * counted / 1_000";
const CUT = "const cut = setTimeout(() => socket.destroy(), ms);\n  socket.once(\"close\", () => clearTimeout(cut));";
const END = "const end = setTimeout(() => socket.destroy(), times.totalMs);";

const FAULTS = {
  "outside-admit": { [R]: [[ADMIT, NO_ADMIT]] },
  "outside-admit-chat-pool": { [R]: [[ADMIT, NO_ADMIT]], [APP]: [["preAuth: pools.preAuth,", "preAuth: pools.foreground,"]] },
  "head-after-sign-in": { [R]: [[HEAD, `await admit(reply, () => requestSession(preAuth, request));\n    ${HEAD}`]] },
  "known-key-not-asked": { [R]: [["if (!known && ", "if ("]] },
  "sum-each-time": { [R]: [["if (!sum || performance.now() - sum.at >= times.sumMs) {", "if (true) {"]] },
  "wait-before-place": { [R]: [[PLACE,
    "const open = !socket.destroyed;\n    await new Promise((r) => setTimeout(r, 200));\n    const lease = open ? places.take(session.accountId) : undefined;"]] },
  "destroyed-not-checked": { [R]: [[PLACE, "const lease = places.take(session.accountId);"]] },
  "freed-at-close": { [R]: [["if (!taken.working) lease.release();", "lease.release();"]] },
  "freed-twice": { [P]: [["if (!held) return;\n", ""]] },
  "not-freed-after-throw": { [R]: [["} finally {\n            taken.lease.release();\n          }",
    "  taken.lease.release();\n          } catch (error) {\n            throw error;\n          }"]] },
  "not-freed-after-failed-read": { [R]: [["uploads.get(request)?.lease.release();\n", ""]] },
  // Each of these two alone is covered by the failed read of a phone that left; together with it they are not.
  "destroyed-not-checked-and-failed-read": { [R]: [[PLACE, "const lease = places.take(session.accountId);"],
    ["uploads.get(request)?.lease.release();\n", ""]] },
  "wait-before-place-and-failed-read": { [R]: [[PLACE,
    "const open = !socket.destroyed;\n    await new Promise((r) => setTimeout(r, 200));\n    const lease = open ? places.take(session.accountId) : undefined;"],
    ["uploads.get(request)?.lease.release();\n", ""]] },
  "speed-without-early": { [P]: [["let got = 0, ticks = 0;", "let got = 0, ticks = 0;\n    const early = payload.readableLength;"],
    [SPEED, `got - early > times.bytesPerSecond * counted / 1_000`]] },
  "speed-of-connection": { [P]: [[SPEED, "payload['socket'].bytesRead > times.bytesPerSecond * counted / 1_000"]] },
  "no-close-header": { [R]: [['reply.header("connection", "close");', ""]] },
  "no-cut": { [R]: [["setTimeout(() => socket.destroy(), ms)", "setTimeout(() => undefined, ms)"]] },
  "cut-at-finish": { [R]: [[CUT, `reply.raw.once("finish", () => {\n    ${CUT}\n  });`]] },
  "no-end": { [R]: [[END, "const end = setTimeout(() => undefined, times.totalMs);"]] },
  "end-not-cleared": { [R]: [["clearTimeout(end);\n", ""]] },
  "reader-on-app": { [R]: [["void app.register(async (scope) => {",
    "for (const type of types) app.addContentTypeParser(type, (_r, payload) => readBody(payload, times));\n    void app.register(async (scope) => {"]] },
  "no-second-look": { [APP]: [["const error = await secondLook(pool, request, thrown);", "const error = thrown;"]] },
};

const [name, log] = process.argv.slice(2);
const tests = name === "no-second-look" ? ["src/auth/suspended.test.ts", "-t", "the store's 401"]
  : ["src/files/receive.test.ts", "src/files/receive-parts.test.ts"];
const run = spawnSync("../../node_modules/.bin/vitest", ["run", "--no-fsModuleCache", "--maxWorkers", "2",
  "--root", ".", "--config", "../../../../data/t056-a6/fault.config.mjs", "--dir", "src", ...tests],
{ encoding: "utf8", env: { ...process.env, FAULT: JSON.stringify({ name, files: FAULTS[name] }) } });
const out = `${run.stdout}${run.stderr}`;
writeFileSync(`../../../../data/t056-a6/${log}`, out);
const red = [...new Set(out.split("\n").filter((line) => /^\s+×/.test(line)).map((line) => line.trim()))];
const loaded = [...new Set(out.match(/FAULT LOADED [^\n]+/g) ?? [])];
console.log(`== ${name}: exit ${run.status}; ${loaded.join(", ") || "NOT LOADED"}; ${/Tests\s+[^\n]+/.exec(out)?.[0] ?? "no count"}; ${log}`);
for (const line of red.slice(0, 5)) console.log(`   ${line}`);
