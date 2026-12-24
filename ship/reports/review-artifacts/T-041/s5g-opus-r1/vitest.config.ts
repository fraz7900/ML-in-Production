// Scratch only. FAULT=<name> replaces source text on its way into the test run; no file of the repository is changed.
// SCOPE=own runs the tests of this folder, anything else the backend's own test files.
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const here = fileURLToPath(new URL(".", import.meta.url));
const backend = fileURLToPath(new URL("../../projects/yaarian/services/backend/", import.meta.url));

type Swap = [file: string, from: string, to: string];
const RETHROW = "removals.some((removal) => removal.status === \"rejected\" && removal.reason instanceof HeldTooLong)";
const FAULTS: Record<string, Swap[]> = {
  "1661-gone": [["src/rooms/media.ts", RETHROW, "false"]],
  "1661-any-error": [["src/rooms/media.ts", RETHROW, "removals.some((removal) => removal.status === \"rejected\")"]],
  "ask-before-signing": [["src/rooms/media.ts",
    "const headers = { \"Content-Type\": \"application/json\", ...await signer.authHeader(grant) };",
    "if (!mayAsk()) throw new HeldTooLong(); const headers = { \"Content-Type\": \"application/json\", ...await signer.authHeader(grant) }; mayAsk = () => true;"]],
  "pause-always": [["src/rooms/media.ts", "return postponeCleanup(db, services, callId, error instanceof HeldTooLong);",
    "return postponeCleanup(db, services, callId, true);"]],
  "block-waits": [["src/safety/routes.ts", "FOR UPDATE SKIP LOCKED", "FOR UPDATE"]],
  "closing-waits": [["src/auth/replace.ts", "FOR UPDATE SKIP LOCKED", "FOR UPDATE"]],
  "no-loop": [["src/app.ts", "if (!closeRequested) mustEnd = startMustEnd(", "if (false) mustEnd = startMustEnd("]],
  "one-page": [["src/calls/must-end.ts", "while (listed === BATCH && !stop.aborted)", "for (let once = 0; once < 1; once++)"]],
  "closed-is-staff": [["src/calls/must-end.ts", "CASE WHEN status = 'closed' THEN 'hangup' ELSE 'staff' END", "'staff'"]],
  "retry-measures-both": [["src/test-call-ends.ts", "took.get(reply) ?? performance.now() - started", "performance.now() - started"]],
  "ask-waits-not-for-ring": [["src/calls-held-row.test.ts", "for (const call of [live, ring]) await rung(call);", ""]],
  "1741-old-form": [["src/calls-held-row.test.ts", "[await people.friendCall(\"ringing\"), await people.friendCall(\"ringing\")];", "[await people.friendCall(\"accepted\"), await people.friendCall(\"ringing\")];"],
    ["src/calls-held-row.test.ts", "for (const call of [live, ring]) await rung(call);", ""],
    ["src/calls-held-row.test.ts", "expect((await people.action(live.callee, live.id, \"accept\")).statusCode).toBe(200);", ""]],
  "scanner-1722": [["src/lock-sites.ts", ".replace(/(?<!\\\\)((?:\\\\\\\\)*)\\\\[nr]/g, \"$1\\n\")", ".replace(/\\\\[nr]/g, \"\\n\")"]],
  "scanner-1521": [["src/lock-sites.ts", "/('(?:[^']|'')*')|\\$([A-Za-z_]\\w*)?\\$(?!\\{)[\\s\\S]*?\\$\\2\\$/g",
    "/(\\u0001)|\\$([A-Za-z_]\\w*)?\\$(?!\\{)[\\s\\S]*?\\$\\2\\$/g"]],
};
const fault = process.env.FAULT;
const swaps = fault ? FAULTS[fault] : [];
if (!swaps) throw new Error(`no fault ${fault}`);

export default defineConfig({
  root: process.env.SCOPE === "own" ? here : backend,
  cacheDir: `${here}cache`,
  plugins: [{
    name: "fault", enforce: "pre",
    transform(code: string, id: string) {
      let changed = code;
      for (const [file, from, to] of swaps) {
        if (id.split("?")[0] !== backend + file) continue;
        if (!changed.includes(from)) throw new Error(`fault ${fault}: text not found in ${file}`);
        changed = changed.split(from).join(to);
      }
      return changed === code ? undefined : { code: changed, map: null };
    },
  }],
  test: { testTimeout: 15_000, hookTimeout: 15_000, maxWorkers: 1 },
});
