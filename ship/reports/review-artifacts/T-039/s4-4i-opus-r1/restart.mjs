// node data/phone-command-opus-r3/restart.mjs : --stop and a start after the computer was restarted in the middle of a run.
import { mkdtempSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
const dir = mkdtempSync(fileURLToPath(new URL("./restart-", import.meta.url)));
Object.assign(process.env, { TMPDIR: dir, TSX_DISABLE_CACHE: "1" });
const scripts = "../../projects/yaarian/scripts/";
const { register } = await import("../../projects/yaarian/node_modules/tsx/dist/esm/api/index.mjs");
register();
const { runPhoneCallTest: run } = await import(`${scripts}phone-call-test.ts`);
const { readRunNote, writeRunNote } = await import(`${scripts}phone-test-cleanup.ts`);
const { phoneFingerprint } = await import(`${scripts}phone-test-phones.ts`);
const SALT = "0".repeat(32), path = join(dir, "note.json"), DB = `yaarian_e2e_${"b".repeat(24)}`;
const ok = (stdout = "") => ({ ok: true, stdout, stderr: "", code: 0 });
const proc = (pid) => ({ pid, startTime: "old", port: 0 });
writeRunNote(path, { version: 1, startedAt: "x", runner: proc(11), livekitStarted: true, livekitOwner: "a".repeat(32), database: DB, backend: proc(12), metro: proc(13), phoneSalt: SALT,
  phones: ["FAKE_ONE", "FAKE_TWO"].map((s) => ({ fingerprint: phoneFingerprint(SALT, s), appOpened: true, reversePorts: [{ phonePort: 8081, hostPort: 8081 }] })) });
let up = false;
const lines = [], signals = [];
const deps = {
  notePath: path, env: {}, print: (l) => lines.push(l), nowMs: () => 1, sleep: async () => {},
  readProcessStartTime: (pid) => (pid === 12 ? "another program" : null), processExists: (pid) => pid === 12,
  killProcess: (pid) => signals.push(pid), resolveAdb: () => "adb",
  execAdb: async () => ok("List of devices attached\n\n"),
  execLiveKit: async () => (up ? ok("Nothing runs.\n") : { ok: false, code: 1, stdout: "", stderr: "ERROR: Could not list running containers for yaarian-phone-test; nothing was changed.\n" }),
  dropDatabase: async () => { if (!up) throw new Error("ECONNREFUSED"); },
  onSigint: () => () => {},
};
const say = async (name, options) => { lines.length = 0; const code = await run(options, deps); console.log(`\n## ${name}: ${code}\n${lines.join("\n")}`); };
await say("start first", { mode: "run", proof: "b", apkPath: "x" });
await say("--stop, Docker and Postgres down", { mode: "stop" });
up = true;
await say("--stop, both up again", { mode: "stop" });
await say("start again (no phone attached)", { mode: "run", proof: "b", apkPath: "x" });
console.log("signals sent:", signals, "note:", readRunNote(path).note);
