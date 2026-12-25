// F-T-015-602 (PR #102, slice 2e.2; runtime from #101) reproduction by the Phase 2 Opus second reviewer.
// Place in projects/yaarian/apps/mobile/__tests__/ and run `npx jest __tests__/p2-opus-repro-602.test.ts`.
// Documented behaviour (docs/call-lifecycle.md "Reconciliation ordering"): "On each socket open and on foreground,
// refresh every known live ID, including during joining and active." and ("Deadlines and event precedence") "Inspect
// them again on foreground." The controller has `refresh()` (unit-tested in callControllerReconcile), but no app code
// calls it: SignedInApp's `connectEvents({ onStatus: setSocketStatus })` only stores the status, the runtime exposes no
// socket-open or foreground hook, and nothing subscribes to AppState. A ring whose call.cancelled / call.ended was lost
// during a socket gap is therefore never reconciled (incomingRinging has no poll), and joining/active are never refreshed.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const SRC = join(__dirname, "..", "src");

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

test("F-T-015-602 some app code refreshes the call controller on socket open and on foreground", () => {
  const callers = sources(SRC)
    .filter((path) => !path.endsWith(join("calls", "CallController.ts")) && !path.endsWith(join("calls", "callReads.ts")))
    .filter((path) => /controller\??\.refresh\(\)|\.refresh\(\);?\s*\/\/\s*call/.test(readFileSync(path, "utf8")));
  expect(callers).not.toEqual([]); // FAILS at 08aaf3f: no caller anywhere in src
});

test("F-T-015-602 the socket status handler does more than store the status", () => {
  const app = readFileSync(join(SRC, "SignedInApp.tsx"), "utf8");
  expect(app).not.toMatch(/onStatus:\s*setSocketStatus\s*,/); // FAILS at 08aaf3f
});
