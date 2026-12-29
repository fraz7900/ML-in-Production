// Run from services/backend. Arguments: the names of the faults to plant, one run for each.
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";

const R = "src/files/receive.ts", APP = "src/app.ts";
const ADMIT = "const session = await admit(reply, () => requestSession(preAuth, request));";
const NO_ADMIT = "const session = await requestSession(preAuth, request);";
const HEAD = "const head = checkHead(request, kind, types);";
const PLACE = "const lease = socket.destroyed ? undefined : places.take(session.accountId);";
const SPEED = "got > times.bytesPerSecond * counted / 1_000";

const FAULTS = {
  "outside-admit": { [R]: [[ADMIT, NO_ADMIT]] },
  "outside-admit-chat-pool": { [R]: [[ADMIT, NO_ADMIT]], [APP]: [["preAuth: pools.preAuth,", "preAuth: pools.foreground,"]] },
  "head-after-sign-in": { [R]: [[HEAD, `await admit(reply, () => requestSession(preAuth, request));\n    ${HEAD}`]] },
  "known-key-not-asked": { [R]: [["if (!known && ", "if ("]] },
  "sum-each-time": { [R]: [["if (!sum || performance.now() - sum.at >= times.sumMs) {", "if (true) {"]] },
  "wait-before-place": { [R]: [[PLACE,
    "const open = !socket.destroyed;\n    await new Promise((r) => setTimeout(r, 200));\n    const lease = open ? places.take(session.accountId) : undefined;"]] },
  "freed-at-close": { [R]: [["if (!taken.working) lease.release();", "lease.release();"]] },
  "freed-twice": { [R]: [["if (!held) return;\n", ""]] },
  "not-freed-after-throw": { [R]: [["} finally {\n            taken.lease.release();\n          }",
    "  taken.lease.release();\n          } catch (error) {\n            throw error;\n          }"]] },
  "speed-without-early": { [R]: [["let got = 0, ticks = 0;", "let got = 0, ticks = 0;\n    const early = payload.readableLength;"],
    [SPEED, `got - early > times.bytesPerSecond * counted / 1_000`]] },
  "speed-of-connection": { [R]: [[SPEED, "payload['socket'].bytesRead > times.bytesPerSecond * counted / 1_000"]] },
  "no-close-header": { [R]: [['reply.header("connection", "close");', ""]] },
  "no-cut": { [R]: [["setTimeout(() => socket.destroy(), ms)", "setTimeout(() => undefined, ms)"]] },
  "reader-on-app": { [R]: [["void app.register(async (scope) => {",
    "for (const type of types) app.addContentTypeParser(type, (_r, payload) => readBody(payload, times));\n    void app.register(async (scope) => {"]] },
};

for (const name of process.argv.slice(2)) {
  const run = spawnSync("../../node_modules/.bin/vitest", ["run", "--no-fsModuleCache", "--maxWorkers", "2",
    "--root", ".", "--config", "../../../../data/t056-a6/fault.config.mjs", "--dir", "src", "src/files/receive.test.ts"],
  { encoding: "utf8", env: { ...process.env, FAULT: JSON.stringify({ name, files: FAULTS[name] }) } });
  const out = `${run.stdout}${run.stderr}`;
  writeFileSync(`../../../../data/t056-a6/fault-${name}.log`, out);
  const red = [...new Set(out.split("\n").filter((line) => /^\s+×/.test(line)).map((line) => line.trim()))];
  const loaded = [...new Set(out.match(/FAULT LOADED [^\n]+/g) ?? [])];
  console.log(`== ${name}: exit ${run.status}; ${loaded.join(", ") || "NOT LOADED"}; ${/Tests\s+[^\n]+/.exec(out)?.[0] ?? "no count"}`);
  for (const line of red.slice(0, 6)) console.log(`   ${line}`);
}
