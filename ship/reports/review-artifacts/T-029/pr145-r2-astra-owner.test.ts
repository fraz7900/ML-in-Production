import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { s0Violations } from "./lock-sites.js";
it("pair keys must not allow locking both parties by shadowing me",()=>{
 const fixture = `async function off(db, friendship, me) {
  await lockPairKeys(db, [friendship.account_a, friendship.account_b], "exclusive");
  for (const me of [friendship.account_a, friendship.account_b]) {
    await db.query("SELECT status FROM accounts WHERE id = $1 FOR NO KEY UPDATE", [me]);
  }
}`;
 const db=readFileSync(new URL("./db.ts",import.meta.url),"utf8");
 expect(s0Violations(new Map([["db.ts",db],["off.ts",fixture]])).filter(v=>v.file==="off.ts"&&v.rule.startsWith("S0-1"))).not.toEqual([]);
});
