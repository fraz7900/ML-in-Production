// Deliberate faults, only in my own copies. copy: faults A to D, one per test file. copy2: E (limits) and F (pass timing).
import { cpSync, readFileSync, writeFileSync } from "node:fs";
const root = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s4-design/data/t041-s5c3f-opus-r1/";
cpSync(`${root}copy`, `${root}copy2`, { recursive: true, verbatimSymlinks: true });
const edit = (copy, file, pairs) => {
  const path = `${root}${copy}/services/backend/src/${file}`;
  let text = readFileSync(path, "utf8");
  for (const [from, to] of pairs) {
    if (!text.includes(from)) throw new Error(`not found in ${file}: ${from}`);
    text = text.replace(from, () => to);
  }
  writeFileSync(path, text);
};
// A: the ring lasts twice as long.
edit("copy", "calls/routes.ts", [["config.CALL_RING_TIMEOUT_SECONDS * 1000);", "config.CALL_RING_TIMEOUT_SECONDS * 2000);"]]);
// B: only the closing pass may wait 12 s.
const attendance = `${root}copy/services/backend/src/rooms/attendance.ts`;
const text = readFileSync(attendance, "utf8");
const at = text.indexOf("export async function closeUnknownAttendance");
writeFileSync(attendance, text.slice(0, at) + text.slice(at).replace("SET_LIMITS, RECORD_LIMITS", 'SET_LIMITS, ["12000", "12000"]')
  .replace("statementTimeoutMs: RECORD_STATEMENT_TIMEOUT_MS", "statementTimeoutMs: 12_000"));
// C: the sign-in is not read again.
edit("copy", "rooms/routes.ts", [["if (!signedIn) throw new HttpError(401, \"unauthorized\");", "void signedIn;"]]);
// D: the lock scan as it was before the change, under the new test.
writeFileSync(`${root}copy/services/backend/src/lock-sites.ts`, readFileSync(`${root}scan/base.ts`));
// E: no friend request is allowed any more: the twin test must notice, because this limit is real again.
edit("copy2", "limits.ts", [["requests: 10", "requests: 0"]]);
// F: when does a maintenance pass run?
edit("copy2", "app.ts", [["maintenance = (async () => {", "const t0 = Date.now(); console.log('PASS start', t0); maintenance = (async () => {"],
  [".finally(() => { maintenance = undefined; });", ".finally(() => { console.log('PASS end', Date.now(), Date.now() - t0); maintenance = undefined; });"]]);
edit("copy2", "attendance.test.ts", [["const call = await practice();\n        await sql(`INSERT INTO reports", "console.log('REPORT', Date.now()); const call = await practice();\n        await sql(`INSERT INTO reports"]]);
console.log("done");
