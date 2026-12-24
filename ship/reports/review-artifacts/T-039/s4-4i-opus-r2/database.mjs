// Isolated unit test of the gate callbacks and the exact database statements.
// No port allocation, process start, guard or real database in this unit.
import {readFileSync} from "node:fs";
import {stripTypeScriptTypes} from "node:module";
const source=name=>readFileSync(new URL("../../projects/yaarian/scripts/"+name+".ts",import.meta.url),"utf8");
const main=source("phone-call-test"), backend=source("e2e-backend");
function part(file,start,end){const i=file.indexOf(start),j=file.indexOf(end,i);if(i<0||j<0)throw Error(start);return file.slice(i,j)}
const logic=`
async function unit(when,fail){
 let interrupted=false,writable=true,plannedDb,adminUrl,admin,database,adminLost=false;
 const note={},ops=[],NOTE_FAILED="note",saveNote=()=>{ops.push("save:"+writable);return writable};
 function event(name){if(name===when){ops.push(fail?"note unavailable":"Ctrl-C");if(fail)writable=false;else interrupted=true}}
 const namespace="yaarian_e2e_"+"a".repeat(24),storage={DATABASE_URL:"http://localhost"};
 const createAdmin=()=>({connect:async()=>event("connect"),query:async sql=>{ops.push(sql.split(" ")[0]);event("query")}});
 ${part(main,"const heldBack =","const unsubscribeSigint")}
 const options={
 ${part(main,"onDatabasePlanned: (database)","onProcessStarted: (pid) => { backendPid")}
 };
 try{
 event("redis");
 ${part(backend,"await options.onDatabasePlanned","const launcher =")}
 ${part(backend,"options.onProcessPlanned?.();","child = spawnFn")}
 ops.push("spawn");
 }catch(e){if(e.message!=="not begun")throw e}
 if(database)ops.push("drop planned");
 return ops;
}
`;
const unit=Function(stripTypeScriptTypes(logic)+";return unit")();
for(const when of ["redis","connect","query"])for(const fail of [false,true]){
 const ops=await unit(when,fail);
 const unexpected=ops.slice(ops.findIndex(x=>["Ctrl-C","note unavailable"].includes(x))).filter(x=>x==="CREATE"||x==="spawn");
 console.log(fail?"911/1164":"905/1165",when,unexpected.length?"FAIL":"PASS",ops);
 if(unexpected.length)process.exitCode=1;
}
