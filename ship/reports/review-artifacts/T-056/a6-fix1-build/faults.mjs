// Run from services/backend: node faults.mjs <fault>... . One fault, one run, log fault-<fault>.log.
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";

const R = "src/files/receive.ts", P = "src/files/receive-parts.ts", APP = "src/app.ts";
const END = `const end = setTimeout(() => socket.destroy(), times.totalMs);
    const over = () => {
      clearTimeout(end);
      socket.off("close", over);
    };
    socket.once("close", over);
    reply.raw.once("close", over);
`;
const STAGE = "const session = await inTime(ask(request, reply, kind, head), times.stageMs);";
const TRIES = 'await still(rate.check("uploads", owner));';

const FAULTS = {
  "520-age-not-judged": { [R]: [["} while (performance.now() - hint.at >= times.sumMs);", "} while (false);"]] },
  "521-helper-does-nothing": { [R]: [[
    'if (performance.now() >= until || request.raw.socket.destroyed) throw new HttpError(503, "internal");', ""]] },
  "522-word-on-request-line": { [APP]: [['if (code !== "files_full") errorCodes.set(', "errorCodes.set("]] },
  "522-no-notice": { [R]: [['warn("files_full");', ""]] },
  "523-no-catch": { [R]: [["uploads.get(request)?.lease.release();\n", ""]] },
  "524-goes-on-collecting": { [P]: [["end();\n      chunks.length = 0;", "clearInterval(timer);\n      chunks.length = 0;"]] },
  "500-1-no-limit-for-stage": { [R]: [[STAGE, "const session = await ask(request, reply, kind, head);"]] },
  "500-3-type-twice": { [R]: [["said?.length !== 1 ||", "!said ||"]] },
  "500-4-failed-sum-kept": { [R]: [["if (sum?.value === value) sum = undefined;", ""]] },
  "500-5-no-try-for-known-key": { [R]: [[TRIES, ""], ["if (known) return session;", `if (known) return session;\n    ${TRIES}`]] },
  "501-stage-refusal-not-closed": { [R]: [["(!uploads.has(request) || !request.raw.complete)", "!request.raw.complete"]] },
  "501-every-refusal-closes": { [R]: [[" && (!uploads.has(request) || !request.raw.complete)", ""]] },
  "526-destroyed-not-checked": { [R]: [["socket.destroyed ? undefined : places.take(", "places.take("]] },
  "527-end-after-stage": { [R]: [[END, ""], [STAGE, `${STAGE}\n    ${END}`]] },
  "528-listener-kept": { [R]: [['socket.off("close", gone);\n', ""]] },
};

for (const name of process.argv.slice(2)) {
  const run = spawnSync("../../node_modules/.bin/vitest", ["run", "--no-fsModuleCache", "--maxWorkers", "2",
    "--root", ".", "--config", "../../../../data/t056-a6-fix1/fault.config.mjs", "--dir", "src",
    "src/files/receive.test.ts", "src/files/receive-parts.test.ts"],
  { encoding: "utf8", env: { ...process.env, FAULT: JSON.stringify({ name, files: FAULTS[name] }) } });
  const out = `${run.stdout}${run.stderr}`;
  writeFileSync(`../../../../data/t056-a6-fix1/fault-${name}.log`, out);
  const red = [...new Set(out.split("\n").filter((line) => /^\s+×/.test(line)).map((line) => line.trim()))];
  const messages = [...new Set(out.split("\n").filter((line) => /Error:/.test(line)).map((line) => line.trim()))];
  const loaded = [...new Set(out.match(/FAULT LOADED [^\n]+/g) ?? [])];
  console.log(`== ${name}: exit ${run.status}; ${loaded.join(", ") || "NOT LOADED"}; ${/Tests\s+[^\n]+/.exec(out)?.[0] ?? "no count"}`);
  for (const line of red.slice(0, 6)) console.log(`   ${line}`);
  for (const line of messages.slice(0, 4)) console.log(`     ${line.slice(0, 200)}`);
}
