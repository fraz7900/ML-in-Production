// Run from the root with node --import ./projects/yaarian/node_modules/tsx/dist/loader.mjs data/astra-a5/run.mjs
import {createRequire} from "node:module";
import {spawnSync} from "node:child_process";
import {writeFileSync} from "node:fs";
const app="projects/yaarian", backend=app+"/services/backend";
const {Pool}=createRequire(new URL("../../projects/yaarian/services/backend/package.json",import.meta.url))("pg");
const env={...process.env,DEPLOY_ENV:"test",YAARIAN_TEST_DATABASE:"yaarian_astra_a5_test",YAARIAN_DB_TESTS:"1"};
delete env.DATABASE_URL;
const {readConfig}=await import("../../projects/yaarian/services/backend/src/config.ts");
const url=new URL(readConfig(env).DATABASE_URL);
if(url.hostname!=="127.0.0.1")throw Error("nonlocal");
url.pathname="/postgres";
const db=new Pool({connectionString:url.href,connectionTimeoutMillis:2500});
function run(name,cwd,args){
 const r=spawnSync(process.cwd()+"/"+app+"/node_modules/.bin/vitest",["run","--maxWorkers=1",...args],{env,cwd,encoding:"utf8"});
 const output=r.stdout+r.stderr;
 writeFileSync("data/astra-a5/"+name+".log",output);
 console.log(name,r.status,output.slice(-3000));
 if(r.status!==0)process.exitCode=1;
}
try{
 await db.query("CREATE DATABASE yaarian_astra_a5_test");
 try{
  if(!process.argv.includes("--probes-only"))run("suite",backend,["--testTimeout=15000","--hookTimeout=30000",...["command","decisions","k3d1-repro","k3d2-points","lift-and-end","main","nobody-can-tell","read-shape","read","report","rest","tell","truth"].map(f=>"src/staff/"+f+".test.ts")]);
  run("probe",".",["--config","data/astra-a5/vitest.config.mjs"]);
 }finally{
  await db.query("DROP DATABASE yaarian_astra_a5_test");
  console.log("Dropped yaarian_astra_a5_test");
 }
}finally{await db.end()}
