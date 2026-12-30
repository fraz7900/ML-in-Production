import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
const change=(s,a,b)=>{if(!s.includes(a))throw Error("missing "+a);return s.replace(a,()=>b)};
const old=execFileSync("git",["show","7b0a07660fedce3c9960579ff33a7ce5ffe8d109:projects/yaarian/services/backend/src/safety/erase/s7-cases.test.ts"],{encoding:"utf8"});
const story=s=>s.slice(s.indexOf('  it("erases nothing'),s.indexOf('  // §5: due from'));
export default {
 test:{testTimeout:15000,hookTimeout:15000},
 plugins:[{name:"astra-test-probes",enforce:"pre",transform(src,id){
   if(id.endsWith("/src/safety/erase/test-s7-model.ts")){
     const base=execFileSync("git",["show","7b0a07660fedce3c9960579ff33a7ce5ffe8d109:projects/yaarian/services/backend/src/safety/erase/test-s7-model.ts"],{encoding:"utf8"});
     return src+"\n"+change(base.slice(base.indexOf("export async function database(")),"function database(","function oldDatabase(");
   }
   if(id.endsWith("/src/files-switch.test.ts")){
     src=change(src,'read(settings);','const result=read(settings); if (result.ERASING === "all") console.log("read all with files off",result.DEPLOY_ENV);');
     src=change(src,'return (error as','if (settings.ERASING === "all" && settings.FILES === "on" && !settings.FILES_MAX_TOTAL_MB && !settings.FILES_MAX_EVIDENCE_MB) return "fault_all_missing"; return (error as');
     return change(src,'["--import", "tsx",','["--import", "../../../../data/t052-sg-a/child.mjs", "--import", "tsx",');
   }
   if(id.endsWith("/src/safety/erase/test-s7-world.ts")){
     src=change(src,'await loop.tick();',`await loop.tick();
       if(process.env.ASTRA_COUNT || seed===1){
         const n=Number(process.env.ASTRA_COUNT ?? 1);
         await job.query("DELETE FROM messages m USING friendships f, accounts a, accounts b WHERE f.id=m.friendship_id AND f.account_a=a.id AND f.account_b=b.id AND f.removed_at IS NULL AND a.closed_at IS NULL AND b.closed_at IS NULL AND NOT EXISTS(SELECT FROM account_erasures WHERE account_id IN (a.id,b.id)) AND ((a.status='suspended')::int+(b.status='suspended')::int)=$1 AND greatest(a.barred_at,b.barred_at)<(SELECT line FROM erase_line WHERE id=1)",[n]);
       }`);
     return change(src,'await what();',`await what();
       if(table==='blocks' && process.env.ASTRA_WRITE==='delete') await eyes.query("DELETE FROM blocks WHERE blocker=$1 AND target=$2",[other.accountId,me.accountId]);
       if(table==='blocks' && process.env.ASTRA_WRITE==='extra') await eyes.query("INSERT INTO blocks VALUES($1,$2)",[me.accountId,everyone[4].accountId]);
       if(table==='reports' && process.env.ASTRA_WRITE==='report') await eyes.query("DELETE FROM reports WHERE reporter=$1",[me.accountId]);`);
   }
   if(id.endsWith("/src/safety/erase/s7-cases.test.ts")){
     let more='import {oldDatabase} from "./test-s7-model.js";\n'+change(change(src.slice(src.indexOf('  // F-T-052-2225:'),src.lastIndexOf('});')),'await database(w.eyes)','await oldDatabase(w.eyes)'),'keeps a connection','Astra base keeps a connection');
     for(const [name,source] of [['base',old],['head',src]])for(const n of [1,2]){
       let s=change(story(source),'it("erases nothing','it("Astra '+name+' deleting for '+n+' suspended: erases nothing');
       s=change(s,'const ab =', 'process.env.ASTRA_COUNT="'+n+'"; const ab =');
       s=change(s,'await w.advance(w.m.v + 80);',`const check=async()=>expect((await w.eyes.query("SELECT status, suspended_until, barred_at IS NOT NULL as marked FROM accounts WHERE id=$1",[B.accountId])).rows[0]).toEqual({status:"${name==='head'?'suspended':'active'}",suspended_until:null,marked:${name==='head'}});
          await check(); await w.advance(w.m.v + 80); await check();`);
       more+=change(s,'expect(await profiles()', 'await check(); expect(await profiles()');
     }
     return src+'\n'+more+readFileSync("../../../../data/t052-sg-a/probes.ts","utf8");
   }
 }}]
};
