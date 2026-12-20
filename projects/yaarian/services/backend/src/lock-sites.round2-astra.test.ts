// F-T-029-303, 323. In a scratch checkout of 4a53312, copy this alongside
// lock-sites.ts as r2.test.ts. Run vitest run src/r2.test.ts from services/backend.
// Read the real S0b fence as text. No database or changes to production files.
import { execFileSync } from "node:child_process";
import { expect, it as vitestIt } from "vitest";
import { s0Violations } from "./lock-sites.js";
// Adapted after the unchanged commit: skipped when 91eed5e is not in the clone (a shallow CI checkout); the same
// mutations run against in-repo fixtures in lock-sites.test.ts.
const hasFence = (() => { try { execFileSync("git", ["cat-file", "-e", "91eed5e^{commit}"], { stdio: "ignore" }); return true; } catch { return false; } })();
const it = hasFence ? vitestIt : vitestIt.skip;
const src = (file: string) => execFileSync("git", ["show", "91eed5e:projects/yaarian/services/backend/src/"+file], {encoding:"utf8"});
const base = new Map(hasFence ? ["db.ts","friends.ts","safety/routes.ts","rooms/media.ts"].map(f=>[f,src(f)]) : []);
it("unmodified fence",()=>expect(s0Violations(base)).toEqual([]));
function check(name:string,file:string,edit:(text:string)=>string,rule:string) {
  it(name,()=>{
    const before=base.get(file)!;
    const after=edit(before);
    expect(after).not.toBe(before);
    const issues=s0Violations(new Map(base).set(file,after));
    expect(issues.map(i=>i.rule.slice(0,4))).toContain(rule);
  });
}
check("missing A","db.ts",s=>s.replace(/ {2}for \(const seq of seqs\).*/,""),"S0-1");
check("alias both routes","friends.ts",s=>"const readPair = lockAccounts;\n"+s.replaceAll(/await lockPairKeys\(db, \[(.*?)\], "exclusive"\)/g,"await readPair(db, $1)"),"S0-2");
check("late pool key","db.ts",s=>s+'\nawait pool.query("SELECT pg_advisory_xact_lock_shared(1,2)")',"S0-5");
check("second media lock","rooms/media.ts",s=>s+'\nawait db.query("SELECT pg_advisory_lock(1,2)")',"S0-5");
check("spaced session lock","friends.ts",s=>s+'\nawait db.query("SELECT pg_advisory_lock (1,2)")',"S0-5");
const block='await lockPairKeys(db, [me, other], "exclusive");';
check("direct account FU","safety/routes.ts",s=>s.replace(block,block+'\n      await db.query("SELECT 1 FROM accounts WHERE id = ANY($1) FOR UPDATE", [[me, other]]);'),"S0-2");
check("skip P shared","db.ts",s=>s.replace("if (seqs.length !== 2)",'if (seqs.length !== 2 || pair === "shared")').replace('pair === "shared" ? "SELECT pg_advisory_xact_lock_shared($1, $2)" : ',''),"S0-1");
check("block requests shared P","safety/routes.ts",s=>s.replace(block,block.replace("exclusive","shared")),"S0-2");
check("multiline pool key","safety/routes.ts",s=>s.replace(block,block+'\n      await pool.query(\n        "SELECT pg_advisory_xact_lock_shared(0, $1)", [1]);'),"S0-5");
