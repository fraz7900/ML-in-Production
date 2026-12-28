import {spawn} from "node:child_process";
import {createRequire} from "node:module";
import {writeFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
const backend = new URL("../../projects/yaarian/services/backend/",import.meta.url);
const {Client}=createRequire(backend.href+"package.json")("pg");
const a="yaarian_t052s1r4a_test", ag="yaarian_t052s1r4a_guard_test", b="yaarian_t052s1r4b_test", bg="yaarian_t052s1r4b_guard_test";
const env={...process.env,NODE_ENV:"test",YAARIAN_TEST_DATABASE:a,YAARIAN_DB_TESTS:"1",NO_COLOR:"1"};
delete env.DATABASE_URL;
delete env.REDIS_URL;
const {readConfig}=await import("../../projects/yaarian/services/backend/src/config.ts");
const url=new URL(readConfig(env).DATABASE_URL);
if(url.hostname!=="127.0.0.1"||url.port!=="5432"||url.search)throw Error("local defaults only");
async function sql(name,query,params) {
  url.pathname="/"+name;
  const c=new Client({connectionString:url.href});
  await c.connect();
  try { return (await c.query(query,params)).rows } finally {await c.end()}
}
async function state() {
  for(const name of [a,ag,b,bg]){
    console.log(name,await sql(name,`SELECT nspname, count(c.oid) AS relations FROM pg_namespace n LEFT JOIN pg_class c ON c.relnamespace=n.oid
      WHERE nspname !~ '^pg_' AND nspname <> 'information_schema' GROUP BY nspname`));
    console.log(await sql(name,"SELECT relname FROM pg_class WHERE relnamespace='public'::regnamespace ORDER BY 1"));
    console.log("guard locks",await sql(name,"SELECT granted FROM pg_locks WHERE database=(SELECT oid FROM pg_database WHERE datname=current_database()) AND locktype='advisory' AND objid=786195052"));
  }
}
const map="src/safety/erase/map.test.ts";
function run(log,db,files=[map],race=false,workers=1){
  const args=["run","--no-fsModuleCache","--no-cache","--maxWorkers="+workers,...files];
  const options={...env,YAARIAN_TEST_DATABASE:db};
  if(race) options.NODE_OPTIONS="--require="+fileURLToPath(new URL("./race.cjs",import.meta.url));
  console.log(log,db,args.join(" "));
  const proc=spawn("../../node_modules/.bin/vitest",args,{cwd:backend,env:options});
  let out="";
  proc.stdout.on("data",x=>out+=x);
  proc.stderr.on("data",x=>out+=x);
  return new Promise(resolve=>proc.on("close",code=>{
    writeFileSync(new URL(log+".log",import.meta.url),out);
    console.log(log,code,out.split("\n").filter(x=>/CREATE outcome|reached CREATE|Tests  |Duration |Error:|S0 violations/.test(x)).slice(0,8).join("\n"));
    if(code && !out.includes("Tests  ")) console.log(out.slice(-900));
    resolve(code);
  }));
}
switch(process.argv[2]){
 case "start":
  if((await sql("postgres","SELECT datname FROM pg_database WHERE datname=ANY($1)",[[a,ag,b,bg]])).length) throw Error("database already present");
  console.log("all four absent");
  await Promise.all([run("first1",a,[map],true),run("first2",a,[map],true)]);
  await Promise.all([run("pairA",a),run("pairB",b)]);
  await Promise.all([run("same1",a),run("same2",a)]);
  await run("beside",a,[map,"src/safety/erase/f6b-hold.test.ts"],false,2);
  await state();
  break;
 case "scope":
  await run("safety",a,["src/safety/"],false,2);
  await run("scans",a,["src/lock-sites","src/test-db","src/accept-marker.test.ts","src/email-confirmed-at.test.ts"],false,2);
  await state();
  break;
 case "state": await state(); break;
 case "ci":
  await run("other-first",a,["src/consent-receipts.test.ts"]);
  console.log("saved first",await sql(a,"SELECT to_regclass('public.t052_bio_log_two') AS saved"));
  await run("ci1",a,[map]);
  await run("ci2",a,[map,"-t","keeps migrations inside"]);
  await state();
  break;
 case "extras":
  for(const tag of ["sequence","archive","matview","alter","rollback","dirty","commitfile","lasting","dropped","wait","slow","enum","forced","collision"]){
    await run(tag,a,[map,"-t","astra "+tag]);
  }
  await state();
  break;
}
