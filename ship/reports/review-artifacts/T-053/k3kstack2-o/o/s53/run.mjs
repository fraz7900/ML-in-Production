// Run from the root with node --import ./projects/yaarian/node_modules/tsx/dist/loader.mjs data/k3r2s/run.mjs
import {createRequire} from "node:module";
import {spawnSync} from "node:child_process";
import {writeFileSync,existsSync} from "node:fs";
const app="projects/yaarian", backend=app+"/services/backend";
const {Pool}=createRequire(new URL("../../../../projects/yaarian/services/backend/package.json",import.meta.url))("pg");
const env={...process.env,DEPLOY_ENV:"test",YAARIAN_TEST_DATABASE:"yaarian_k3ro_test",YAARIAN_DB_TESTS:"1"};
delete env.DATABASE_URL;
if(process.argv[2]==="extra")env.FAULT_SET="extra";
const {readConfig}=await import("../../../../projects/yaarian/services/backend/src/config.ts");
const url=new URL(readConfig(env).DATABASE_URL);
if(url.hostname!=="127.0.0.1")throw Error("nonlocal");
url.pathname="/postgres";
const db=new Pool({connectionString:url.href,connectionTimeoutMillis:2500});
if(process.argv[2]==="check"){
 console.log((await db.query("SELECT EXISTS (SELECT 1 FROM pg_database WHERE datname='yaarian_k3ro_test') AS present")).rows);
 await db.end();process.exit(0);
}
function run(name,cwd,args){
 const r=spawnSync(process.cwd()+"/"+app+"/node_modules/.bin/vitest",["run","--maxWorkers=1",...args],{env,cwd,encoding:"utf8"});
 const output=r.stdout+r.stderr;
 writeFileSync("data/k3r2s/"+name+".log",output);
 console.log(name,r.status,output.slice(-3000));
 if(r.status!==0)process.exitCode=1;
}
try{
 if(process.argv[2]==="tty"){
  while(!existsSync("data/k3r2s/e-suite.log"))await new Promise(resolve=>setTimeout(resolve,3000));
  await new Promise(resolve=>setTimeout(resolve,1500));
  const r=spawnSync("node",["data/k3r2s/tty.mjs"],{encoding:"utf8"});
  console.log("tty",r.status,r.stderr);
 }
 await db.query("CREATE DATABASE yaarian_k3ro_test");
 try{
  const [name,...args]=process.argv.slice(2);
  if(args[0]==="batch"){
   for(const item of args.slice(1)){
    console.log("start",item);
    if(item==="suite")run(name+"-suite",backend,["--testTimeout=15000","--hookTimeout=30000","src/staff/",...(name==="g"?["src/safety/"]:["src/lock-sites","src/auth/account-status.test.ts","src/upgrade.test.ts"])]);
    else if(item==="scan")run(name+"-scan",backend,["src/lock-sites.pstatic-s5d2.test.ts","-t","real production sources"]);
    else if(item==="retention")run(name+"-retention",backend,["src/backend.test.ts","-t","validates reports and retains preserved rows"]);
    else if(item==="type"){
     const r=spawnSync("npm",["run","typecheck"],{env,cwd:app,encoding:"utf8"});
     writeFileSync("data/k3r2s/"+name+"-type.log",r.stdout+r.stderr);console.log("typecheck",r.status);
    }else run(name+"-"+item,".",["--configLoader","native","--config","data/k3r2s/vitest.config.mjs","--project",item,"--reporter=verbose"]);
   }
  }else if(args[0]==="suite")run(name,backend,["--testTimeout=15000","--hookTimeout=30000","src/staff/","src/lock-sites",...args.slice(1)]);
  else run(name,".",["--config","data/k3r2s/vitest.config.mjs",...args]);
 }finally{
  await db.query("DROP DATABASE yaarian_k3ro_test");
  console.log("Dropped yaarian_k3ro_test");
 }
}finally{await db.end()}
