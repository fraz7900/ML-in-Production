import {it, expect} from "vitest";
import {readFileSync} from "node:fs";
import {s0Violations} from "./lock-sites.js";
it("S5b catches a single SQL literal with an unaliased first table followed by JOIN",()=>{
 const src=readFileSync(new URL("./consent/routes.ts",import.meta.url),"utf8");
 const old='await lockPairKeys(db, [row.account_a, row.account_b], "shared");';
 expect(src).toContain(old);
 const sql='await db.query("SELECT 1 FROM friendships JOIN accounts a ON a.id = friendships.account_a WHERE friendships.id = $1 FOR UPDATE OF a", [row.id]);';
 const issues=s0Violations(new Map([["consent/routes.ts",src.replace(old,sql)]]));
 expect(issues.some(x=>x.rule.startsWith("S5b-1"))).toBe(true);
});
