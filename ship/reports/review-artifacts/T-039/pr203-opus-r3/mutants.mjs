// One changed copy per line; runs the pull request's own test on it, 2 at a time. "green" = the change goes unnoticed.
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { makeTree } from "./setup.mjs";

const B = "e2e-backend.ts";
const C = "phone-test-cleanup.ts";
const tmp = join(dirname(fileURLToPath(import.meta.url)), "tmp");
mkdirSync(tmp, { recursive: true });

const mutants = {
  "control-unchanged": [],
  // 801
  "801-run-error-only": [[B, "if (cleanupErrors.length === 0) throw runError;", "throw runError;"]],
  "801-one-cleanup-failure-ignored": [[B, "if (cleanupErrors.length === 0) throw runError;", "if (cleanupErrors.length < 2) throw runError;"]],
  "801-always-wrapped": [[B, "if (cleanupErrors.length === 0) throw runError;", ""]],
  "801-errors-order": [[B, "[runError, ...cleanupErrors],", "[...cleanupErrors, runError],"]],
  "801-message-not-run-first": [[B, "`${runMessage}; cleanup failed: ${leftoverNotes.join(\"; \")}`", "`cleanup failed: ${leftoverNotes.join(\"; \")}; ${runMessage}`"]],
  "801-stop-not-in-message": [[B, "leftoverNotes.push(\"child process could not be stopped\");", ""]],
  "801-drop-not-in-message": [[B, "dropError instanceof Error ? dropError.message : `could not drop run-owned test database ${database}`,", "\"x\","]],
  "stop+drop-message-without-name": [[B, "`backend cleanup failed (database ${database} may remain)`", "\"backend cleanup failed\""]],
  // 802
  "802-no-check": [[C, "if (valid.status !== \"ok\") {", "if (false) {"]],
  // 803, the seven
  "803-1-straight-write": [[C, "renameSync(tmpPath, notePath);", "writeFileSync(notePath, readFileSync(tmpPath)); chmodSync(notePath, 0o600); unlinkSync(tmpPath);"]],
  "803-2-stop-error-alone": [[B, "if (hasStopError) throw stopError;", ""]],
  "803-3-not-ready": [[B, "if (!ready) {", "if (false) {"]],
  "803-4-startTime": [[C, " && value.startTime.length > 0", ""]],
  "803-5-tmp-stays": [[C, "      unlinkSync(tmpPath);\n    } catch {", "    } catch {"]],
  "803-6-fresh-listener": [[B, "freshAdmin.on?.(\"error\", () => {});", ""]],
  "803-7-admin-end": [[C, "    await admin.end();\n", ""]],
  // sample of rounds 1 and 2
  "s-name-guard": [[C, "/^yaarian_e2e_[0-9a-f]{24}$/", "/^yaarian_e2e_[0-9a-f]{24}/"]],
  "s-late-push-dropped": [[C, "        entry = this.nextUndone();\n", "        entry = this.entries.slice(0, Math.max(0, this.entries.indexOf(entry))).reverse().find((e) => !e.done);\n"]],
  "s-no-time-limit": [[C, "return Promise.race([Promise.resolve().then(run), timeout])", "return Promise.race([Promise.resolve().then(run)])"]],
  "s-lost-admin-reused": [[B, "if (adminLost && adminUrl !== undefined) {", "if (false && adminUrl !== undefined) {"]],
  "s-fresh-admin-end": [[B, "await freshAdmin.end();", ""]],
};

const run = (name) => new Promise((resolve) => {
  const dir = makeTree(`mut-${name}`, mutants[name]);
  const child = spawn(process.execPath, ["--import", "tsx", "--test", "scripts/phone-test-cleanup.test.ts"],
    { cwd: dir, env: { ...process.env, TSX_DISABLE_CACHE: "1", TMPDIR: tmp } });
  let out = "";
  child.stdout.on("data", (d) => { out += d; });
  child.stderr.on("data", (d) => { out += d; });
  const timer = setTimeout(() => child.kill("SIGKILL"), 60_000);
  child.on("exit", (code) => {
    clearTimeout(timer);
    const why = code === 0 ? "" : (out.match(/^\s*(?:error: .*|.*(?:Error|ERR_)[^\n]*)$/m)?.[0] ?? "").trim().slice(0, 150);
    console.log(`${code === 0 ? "green" : "RED  "} ${name} ${why}`);
    resolve();
  });
});
const queue = Object.keys(mutants);
await Promise.all([1, 2].map(async () => { while (queue.length > 0) await run(queue.shift()); }));
