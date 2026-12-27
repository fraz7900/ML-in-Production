import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const mobile = "projects/yaarian/apps/mobile";
const box = `${mobile}/src/viewmodel/safetyOutbox.ts`;
const app = `${mobile}/src/SignedInApp.tsx`;
const queue = '      if (unseen && request.kind === "report" && this.claimThanks()) this.queueThanks();\n';
const listener = '          if (unseen && request.kind === "block") reloadFriends();\n';
const before = '      for (const [listener, fallback] of entries) if (!fallback) listener(request, unseen);\n';

const faults = {
  a: [box, queue, queue.replace(" && this.claimThanks()", "")],
  b: [box, queue, queue.replace("if (unseen", "if (entries.length > 0 && unseen")],
  c: [box, queue, queue.replace("unseen && ", "")],
  d: [app, listener, `${listener}          else if (unseen && request.kind === "report") outbox.queueThanks();\n`],
  "d-guarded": [app, listener, `${listener}          else if (unseen && request.kind === "report" && outbox.claimThanks()) outbox.queueThanks();\n`],
  e: [box, queue + "    } finally {", "    } finally {"],
};

for (const [name, [path, find, replacement]] of Object.entries(faults)) {
  const original = readFileSync(path, "utf8");
  if (original.split(find).length !== 2) throw new Error(`Expected one substitution point for ${name}`);
  let source = original.replace(find, replacement);
  if (name === "e") source = source.replace(before, queue + before);
  const marker = `F5H_FAULT_LOADED_${name}`;
  try {
    writeFileSync(path, `${source}\nconsole.info(${JSON.stringify(marker)});\n`);
    const run = spawnSync("npm", ["test", "--", "--runInBand", "f5hApp.test.ts"], { cwd: mobile, encoding: "utf8" });
    if (run.error) throw run.error;
    const log = run.stdout + run.stderr;
    writeFileSync(`data/f5h/fault-${name}.log`, log);
    const counts = log.match(/^Tests:.*$/m)?.[0];
    console.log(`${name}: exit ${run.status}; ${counts}; ${log.includes(marker) ? "loaded" : "marker missing"}`);
    if (!log.includes(marker) || counts === undefined) throw new Error(`Fault ${name} did not run the tests`);
  } finally {
    writeFileSync(path, original);
  }
}
