import {execFileSync} from "node:child_process";
const dir = new URL(".",import.meta.url).pathname;
const root = new URL("../../projects/yaarian/services/backend",import.meta.url).pathname;
const faults = {
  pairCheck: ["OLD.caller IN (reporter, target)", "OLD.caller IN (reporter, target) AND OLD.callee IN (reporter, target)"],
  roundTime: ["COALESCE(OLD.accepted_at, OLD.created_at)", "date_trunc('milliseconds',COALESCE(OLD.accepted_at, OLD.created_at))"],
  skipClosed: ["WHERE call_id = OLD.id", "WHERE closed_at IS NULL AND call_id = OLD.id"],
  orphan: ["AND call_id IS NOT NULL AND call_kind", "AND call_kind"],
  received: ["call?.answered, call?.caller", "call && (call.answered || call.caller !== me), call?.caller"],
  alwaysYes: ["call_answered = OLD.accepted_at IS NOT NULL", "call_answered = true"],
};
const f = process.env.FAULT;
if (f && !faults[f]) throw Error("unknown fault");
const probe = !!process.env.PROBE;
export default {root,cacheDir:dir+"cache",resolve:{alias:{"@src":root+"/src"}},
plugins:[{name:"review", enforce:"pre",
async resolveId(id,importer) {
 if (importer?.startsWith(dir) && !/^(node:|@src|[./])/.test(id)) return this.resolve(id,root+"/src/app.ts",{skipSelf:true});
},
transform(code,id) {
 if(process.env.EXTRA && id.endsWith("/src/safety/erase/report-call-facts.test.ts")){
   process.stderr.write("LOADED extra callee case\n");
   return code.replace('["friend", null, "caller"]','["friend", null, "caller"], ["friend", null, "callee"]');
 }
 if (process.env.OLD && id.endsWith("/src/safety/erase/report-call-facts.test.ts")) {
   console.error("LOADED 261365b0 route tests");
   return execFileSync("git",["show","261365b0:projects/yaarian/services/backend/src/safety/erase/report-call-facts.test.ts"],{encoding:"utf8"});
 }
 if(!f) return;
 const [a,b] = faults[f];
 if(f==="received"){
   if(!id.endsWith("/src/safety/routes.ts"))return;
   if(code.split(a).length!==2) throw Error("missing route");
   return code.replace(a,b)+'\nprocess.stderr.write("LOADED received\\n");';
 }
 if(!id.endsWith("/src/db.ts"))return;
 const line='await db.query(await readFile(new URL(file, directory), "utf8"));';
 if(code.split(line).length!==2)throw Error("missing migrate");
 return code.replace(line,()=>`let sqlText = await readFile(new URL(file,directory),"utf8");
 if(file==="043_report_call_facts.sql"){
   if(sqlText.split(${JSON.stringify(a)}).length!==2)throw Error("missing SQL");
   sqlText=sqlText.replace(${JSON.stringify(a)},${JSON.stringify(b)});
   console.error("LOADED ${f}");
 }
 await db.query(sqlText);`);
}}],
server:{fs:{allow:[root,dir,new URL("../../projects/yaarian",import.meta.url).pathname]}},
test:{maxWorkers:1,testTimeout:120000,hookTimeout:60000,fsModuleCache:false,...(probe?{dir,include:[dir+"review.test.ts"]}:{})}};
