import {createRequire} from "node:module"
import {spawnSync} from "node:child_process"
import {writeFileSync,mkdirSync} from "node:fs"
import {readConfig} from "../../projects/yaarian/services/backend/src/config.ts"
import faults from './plants.mjs'
const here=new URL(".",import.meta.url).pathname
const app=new URL("../../projects/yaarian",import.meta.url).pathname
const cwd=app+"/services/backend"
const {Pool}=createRequire(cwd+"/package.json")("pg")
const env={...process.env,DEPLOY_ENV:"test",YAARIAN_TEST_DATABASE:"yaarian_k3rs_test",YAARIAN_DB_TESTS:"1",NO_COLOR:"1",TMPDIR:here+"tmp",VITEST_FS_MODULE_CACHE:"false"}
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
 console.log(label,r.status,mutant?log.includes("LOADED "+mutant):"",log.match(/Tests +[^\n]+/g)?.at(0)??log.slice(-180))
}
try{
 await db.query("CREATE DATABASE yaarian_k3rs_test")
 try{
  const [start,end]=process.argv.slice(2).map(Number)
 if(!start)test("baseline","",["src/staff/k3k-repro","src/staff/k3k-resume"])
 for(const name of Object.keys(faults).slice(start,end)) test(name,"",[name.startsWith('fg-')?"src/staff/k3k-resume":"src/staff/k3k-repro"],name)
 }finally{
  await db.query("DROP DATABASE yaarian_k3rs_test")
  console.log("Dropped yaarian_k3rs_test")
 }
}finally{await db.end()}
