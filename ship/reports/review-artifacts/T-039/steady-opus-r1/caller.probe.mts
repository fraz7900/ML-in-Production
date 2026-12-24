// What a person sees when processes of the start script are still there. Doubles only: nothing real is started.
import { mkdtempSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { runPhoneCallTest, type PhoneCallTestDeps } from "../../projects/yaarian/scripts/phone-call-test.js";
import { readRunNote } from "../../projects/yaarian/scripts/phone-test-cleanup.js";

const here = dirname(fileURLToPath(import.meta.url));
const LEFT = "ERROR: processes of the script are still there.\n";

async function run(name: string, pressCtrlC: boolean): Promise<void> {
  const notePath = join(mkdtempSync(join(here, "caller-")), "phone-call-test.json");
  const output: string[] = [];
  const calls: string[] = [];
  const ok = (stdout = "") => ({ ok: true, stdout, stderr: "", code: 0 });
  let press = () => {};
  const deps: PhoneCallTestDeps = {
    env: {}, nowMs: () => 1_000_000, notePath, expectedApkSha256: "x",
    print: (line) => output.push(line),
    resolveAdb: () => "adb",
    execAdb: async (_adb, args) => {
      const joined = args.join(" ");
      if (joined === "devices") return ok("S1\tdevice\n");
      return ok(joined.includes("date") ? "1000\n" : "");
    },
    execLiveKit: async (cmd) => {
      calls.push(cmd);
      if (cmd === "stop") return ok("Nothing of this run is running; nothing was changed.\n");
      if (pressCtrlC) press();
      return { ok: false, stdout: "", stderr: LEFT, code: null };
    },
    checkPort: async () => true,
    runWithBackend: async () => {},
    startMetro: async () => ({ pid: 1, port: 8081, stop: async () => {} }),
    readFileSha256: async () => "x",
    fileExists: () => true,
    readProcessStartTime: () => "1",
    processExists: () => false,
    killProcess: () => true,
    dropDatabase: async () => {},
    onSigint: (handler) => { press = handler; return () => {}; },
    measureStep: async () => "pass",
  };
  const code = await runPhoneCallTest({ mode: "run", proof: "a", apkPath: "x" }, deps);
  const note = readRunNote(notePath);
  console.log(`== ${name}: exit ${code}, calls ${calls.join(",")}, note stopped=${note.status === "ok" && note.note.stopped === true}`);
  console.log(output.join("\n"));
  console.log(`says that processes are still there: ${/still there/.test(output.join("\n"))}`);
}
await run("Ctrl-C during the start, processes left", true);
await run("time limit of the start, processes left", false);
