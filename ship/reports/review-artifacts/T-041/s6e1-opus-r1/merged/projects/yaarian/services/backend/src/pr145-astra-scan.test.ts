// Copy to services/backend/src and run with vitest on either revision.
import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { s0Violations } from "./lock-sites.js";

const db = readFileSync(new URL("./db.ts", import.meta.url), "utf8");
const keyed = 'await lockPairKeys(db, [me], "shared");';
const own = 'await db.query("SELECT status FROM accounts WHERE id = $1 FOR NO KEY UPDATE", [me]);';
const other = 'await db.query("SELECT status FROM accounts WHERE id <> $1 FOR NO KEY UPDATE", [me]);';
const fu = 'await db.query("SELECT status FROM accounts WHERE id = $1 FOR UPDATE", [me]);';
function scan(body: string) {
  const fixture = 'async function settings(db, me) {\n' + body + '\n}';
  return s0Violations(new Map([["db.ts", db], ["fixture.ts", fixture]]))
    .filter(v => v.file === "fixture.ts" && v.rule.startsWith("S0-1"));
}
it.each([
  ["non-owner NKU", keyed + other],
  ["FU following allowed own NKU", keyed + own + fu],
  ["FU alone (control)", keyed + fu],
  ["unkeyed own NKU (control)", own],
])("rejects %s", (_, body) => expect(scan(body)).not.toHaveLength(0));
