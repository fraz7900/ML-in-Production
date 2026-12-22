// Copy to services/backend/src and run with vitest. Only mutate in-memory sources.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { s0Violations } from "./lock-sites.js";
const read = (p:string) => readFileSync(new URL(p,import.meta.url), "utf8");
function check(file:string, anchor:string, replacement:string, rule:string) {
  const src=read(file);
  const changed=src.replace(anchor,()=>replacement);
  expect(changed).not.toBe(src);
  const find=(text:string)=>s0Violations(new Map([["db.ts",read("db.ts")],[file,text]])).filter(v=>v.rule.startsWith(rule));
  expect(find(src)).toEqual([]);
  expect(find(changed)).not.toEqual([]);
}
const own='SELECT status FROM accounts WHERE id = $1 FOR NO KEY UPDATE", [me]';
const grant="SELECT * FROM calls WHERE id = $1 AND (NOT $2::boolean OR state IN ('ringing','accepted')) FOR UPDATE";
const keys='await lockPairKeys(db, [friendship.account_a, friendship.account_b], "exclusive");';
it("rejects explicit non-owner binding",()=>check("consent/routes.ts",own,own.replace("[me]","[friend]"),"S0-1"));
it("rejects both accounts via a loop after real pair keys",()=>check("consent/off.ts",keys,keys+`
  for (const me of [friendship.account_a, friendship.account_b]) {
    await db.query("SELECT status FROM accounts WHERE id = $1 FOR NO KEY UPDATE", [me]);
  }`,"S0-1"));
it("rejects a second FU after own NKU",()=>check("consent/routes.ts",own+");",own+');\n      await db.query("SELECT 1 FROM accounts WHERE id = $1 FOR UPDATE", [me]);',"S0-1"));
it("rejects a second FU with SQL line break",()=>check("consent/routes.ts",own+");",own+');\n      await db.query(`SELECT 1 FROM accounts WHERE id = $1 FOR\n        UPDATE`, [me]);',"S0-1"));
it.each(["SHARE","KEY SHARE","NO KEY UPDATE"])("rejects grant FOR %s after quoted SQL identifier",mode=>check("calls/routes.ts",'"'+grant+'"','`SELECT * FROM calls WHERE "id" = $1 FOR '+mode+'`',"S0-8"));
it("rejects join lock on calls",()=>check("calls/routes.ts",grant,"SELECT c.* FROM friendships f JOIN calls c ON c.friendship_id = f.id WHERE c.id = $1 FOR SHARE OF c","S0-8"));
it("rejects missing A(me) despite an empty key request",()=>check("consent/routes.ts",'await lockPairKeys(db, [me], "shared");','await lockPairKeys(db, [], "shared");',"S0-1"));
it("rejects a second FU on joined accounts",()=>check("consent/routes.ts",own+");",own+');\n      await db.query("SELECT a.id FROM friendships f JOIN accounts a ON a.id = f.account_b WHERE f.account_a = $1 FOR UPDATE OF a", [me]);',"S0-1"));
