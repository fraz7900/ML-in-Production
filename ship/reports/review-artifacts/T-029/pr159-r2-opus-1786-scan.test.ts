// Round-2 Opus extra S0-9 mutants (scratch only).
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { s0Violations } from "./lock-sites.js";
const read = (file: string) => readFileSync(new URL("./" + file, import.meta.url), "utf8");
const s09 = (route: string) => s0Violations(new Map([["calls/routes.ts", route], ["db.ts", read("db.ts")]]))
  .filter((v) => v.rule.startsWith("S0-9"));
const route = read("calls/routes.ts");
const share = "  await shareAccountRows(db, [initial.caller, initial.callee]);\n";
const live = "    \"SELECT * FROM calls WHERE id = $1 AND (NOT $2::boolean OR state IN ('ringing','accepted')) FOR UPDATE\", [id, live]);\n";
it("baseline clean", () => expect(s09(route)).toEqual([]));
it("call FU moved before shareAccountRows is caught", () => {
  const moved = route.replace(share, "").replace(live, live + share);
  expect(moved).not.toBe(route);
  expect(s09(moved)).not.toEqual([]);
});
it("FU moved to the plain initial calls read (before keys) is caught", () => {
  const m = route.replace(")) FOR UPDATE\", [id, live]", "))\", [id, live]")
    .replace("\"SELECT * FROM calls WHERE id = $1\", [id]", "\"SELECT * FROM calls WHERE id = $1 FOR UPDATE\", [id]");
  expect(s09(m)).not.toEqual([]);
});
it("account FOR UPDATE replaces call FU is caught", () => {
  const m = route.replace(")) FOR UPDATE\", [id, live]", "))\", [id, live]")
    .replace("await readAccounts(db, initial.caller, initial.callee);", "await db.query(\"SELECT * FROM accounts WHERE id = ANY($1) FOR UPDATE\", [[initial.caller, initial.callee]]);");
  expect(s09(m)).not.toEqual([]);
});
