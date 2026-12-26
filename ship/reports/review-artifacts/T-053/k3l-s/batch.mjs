import {createRequire} from "node:module"
import {spawnSync} from "node:child_process"
import {writeFileSync,mkdirSync} from "node:fs"
import {readConfig} from "../../projects/yaarian/services/backend/src/config.ts"
import faults from "./faults.mjs"
const here=new URL(".",import.meta.url).pathname
const app=new URL("../../projects/yaarian",import.meta.url).pathname
const cwd=app+"/services/backend"
const {Pool}=createRequire(cwd+"/package.json")("pg")
const env={...process.env,DEPLOY_ENV:"test",YAARIAN_TEST_DATABASE:"yaarian_k3ls_test",YAARIAN_DB_TESTS:"1",NO_COLOR:"1",TMPDIR:here+"tmp",VITEST_FS_MODULE_CACHE:"false"}
delete env.DATABASE_URL
mkdirSync(env.TMPDIR,{recursive:true})
const url=new URL(readConfig(env).DATABASE_URL)
if(url.hostname!=="127.0.0.1")throw Error("local only")
url.pathname="/postgres"
const db=new Pool({connectionString:url.href,connectionTimeoutMillis:2500})
function test(label,probe="",args=[],mutant=""){
 const r=spawnSync(app+"/node_modules/.bin/vitest",["run","--configLoader","native","--config",here+"vitest.config.mjs","--maxWorkers=1","--no-file-parallelism","--reporter=verbose",...args],{cwd,env:{...env,PROBE:probe,MUTANT:mutant},encoding:"utf8",maxBuffer:16000000})
 const log=r.stdout+r.stderr
 writeFileSync(here+label+".log",log)
 console.log(label,r.status,mutant?log.includes("LOADED "+mutant):"",log.match(/Tests +[^\n]+/g)?.at(-1)??log.slice(-180))
}
try{
 await db.query("CREATE DATABASE yaarian_k3ls_test")
 try{
  
const groups=[
 [["leakAfterReply","prints the code"],["wrongExpiry","shows and stores"],["plainOnlySticky","keeps the plain"],["denyLive","391:"],["noNow","391:"]],
 [["staleFlag","failed re-read"],["dropDone","failed re-read"],["storedShort","shows and stores"],["duplicate","prints the code"],["wrongLive","391:.*living"]],
 [["wrongKind","714:","k3k-repro"],["oldWrongKind","714:","k3k-repro"],["earlyCode","742:"],["rawRepeat","742:"]]
]
if(process.argv[2]==="1")test("screen","screen")
if(process.argv[2]==="2"){
 test("screens","screen")
 test("focused","",["src/staff/k3l-fresh","src/staff/k3k-repro","-t","743:|743/390:|390:|740:|742:|391:|714:"])
}
for(const [name,pattern,file="k3l-fresh"] of groups[Number(process.argv[2])])test(name,"",["src/staff/"+file,"-t",pattern],name)
 }finally{
  await db.query("DROP DATABASE yaarian_k3ls_test")
  console.log("Dropped yaarian_k3ls_test")
 }
}finally{await db.end()}
