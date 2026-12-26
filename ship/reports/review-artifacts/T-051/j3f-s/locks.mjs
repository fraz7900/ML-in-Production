import {readFileSync, readdirSync} from "node:fs";
import {s0Violations} from "./src/lock-sites.ts";
const sources=new Map(readdirSync("src",{recursive:true,encoding:"utf8"}).filter(e=>e.endsWith(".ts")&&!/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(e)).map(e=>[e,readFileSync("src/"+e,"utf8")]));
const cases=[
["baseline","friends.ts",""],
["alias","friends.ts","UPDATE account_erasures AS e SET sign_in_hash=NULL"],
["quoted","friends.ts",'DELETE FROM "account_erasures"'],
["only","friends.ts","UPDATE ONLY account_erasures SET sign_in_hash=NULL"],
["insert","friends.ts","INSERT INTO account_erasures (account_id,asked_at,due_at) VALUES ($1,$2,$3)"],
["schema","friends.ts","DELETE FROM public.account_erasures"],
["comment","friends.ts","UPDATE /* active */ account_erasures SET sign_in_hash=NULL"],
["escaped","friends.ts",String.raw`UPDATE\naccount_erasures SET sign_in_hash=NULL`],
["only invitation","friends.ts","DELETE FROM ONLY invitations"],
["second","auth/small-clean.ts","UPDATE account_erasures SET sign_in_hash=NULL"],
["no lock","auth/small-clean.ts",""],
["lock with comment","auth/small-clean.ts",""]
];
for(const [kind,file,sql] of cases) {
 let source=sources.get(file);
 if(kind==="no lock")source=source.replace("FOR UPDATE SKIP LOCKED","");
 if(kind==="lock with comment")source=source.replace("FOR UPDATE SKIP LOCKED","FOR UPDATE /* skip busy */ SKIP LOCKED");
 if(sql)source+='\nasync function extra(db) { await db.query(\x60'+sql+'\x60); }';
 console.log(kind, JSON.stringify(s0Violations(new Map(sources).set(file,source)).map(v=>v.rule)));
}
