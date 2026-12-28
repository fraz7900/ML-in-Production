import { readdirSync,readFileSync } from "node:fs";
import {it,expect} from "vitest";
import {s0Violations} from "@src/lock-sites.js";
const root=process.cwd()+"/src/";
const src=new Map(readdirSync(root,{recursive:true,encoding:"utf8"}).filter(f=>f.endsWith(".ts")&&!/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(f)).map(f=>[f,readFileSync(root+f,"utf8")]));
it("scan plants",()=>{
 const raw="pg_advisory_xact_lock(LEAST(a.lock_seq, b.lock_seq), GREATEST(a.lock_seq, b.lock_seq))";
 for(const [key,add,db] of [
 ["alias",'import { lockErasePair as get } from "./db.js";'],
 ["reexport",'export { lockErasePair as get } from "./db.js";'],
 ["db alias",'import { get } from "./db.js";',src.get("db.ts")+'\nexport { lockErasePair as get };'],
 ["raw",'export async function f(db) {await db.query("SELECT '+raw+'")}'],
 ["wrap",null,src.get("db.ts").replace(raw,raw.replace("LEAST","\n LEAST"))],
 ["wrong join",null,src.get("db.ts").replace("b.id = f.account_b WHERE f.id = $1","b.id = f.account_a WHERE f.id = $1")],
 ["raw shared",'export async function f(db) {await db.query("SELECT '+raw.replace("_lock(","_lock_shared(")+'")}'],
 ]){
 const sources=new Map(src);if(add)sources.set("other.ts",add);if(db){expect(db).not.toBe(src.get("db.ts"));sources.set("db.ts",db)}
 console.log(key,s0Violations(sources).map(v=>v.rule));
 }
})
