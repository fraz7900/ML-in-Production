// Run from worktree root with node data/phone-command-astra-r1/checks.mjs
// Only the shell parser is real. No phone, network service or process signal is used.
import {spawnSync} from "node:child_process";
import {mkdtempSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {join} from "node:path";
import {isDeepStrictEqual} from "node:util";
const dir=mkdtempSync(fileURLToPath(new URL("./case-",import.meta.url)));
process.env.TMPDIR=dir;
process.env.TSX_DISABLE_CACHE="1";
process.env.PHONE_TEST_LOCK_FILE=join(dir,'lock');
process.env.PHONE_TEST_OWNER_FILE=join(dir,'owner');
const {register}=await import('../../projects/yaarian/node_modules/tsx/dist/esm/api/index.mjs');
register();
const {runPhoneCallTest:run}=await import('../../projects/yaarian/scripts/phone-call-test.ts');
const p=await import('../../projects/yaarian/scripts/phone-test-phones.ts');
const {readRunNote,writeRunNote}=await import('../../projects/yaarian/scripts/phone-test-cleanup.ts');
const {METRO_LOG_PATH}=await import('../../projects/yaarian/scripts/phone-test-servers.ts');
const ok=(stdout="")=>({stdout,stderr:"",ok:true,code:0});
const fail=stderr=>({stdout:"",stderr,ok:false,code:1});
const phone={serial:"FAKE_ONE",index:1};
const pkg="package:/example/base.apk";
const db="yaarian_e2e_"+"b".repeat(24);
const start={mode:"run",proof:"a",apkPath:"fake.apk"},stop={mode:"stop"};
function check(n,got,want){
 const pass=isDeepStrictEqual(got,want);
 console.log(n,pass?"PASS":"FAIL",JSON.stringify({got,want}));
 if(!pass)process.exitCode=1;
}
function rig(){
 const path=join(mkdtempSync(join(dir,'run-')),'note.json');
 const lines=[],ops=[],ports=new Map(),hooks=new Set();
 function interrupt(){for(const h of hooks)h()}
 const deps={
  notePath:path,env:{},print:s=>lines.push(s),nowMs:()=>100000,readProcessStartTime:()=>"1",
  processExists:()=>false,killProcess:()=>{ops.push('signal');return false},
  sleep:async()=>{throw Error("unexpected polling in a double")},
  dropDatabase:async()=>{ops.push("drop")},resolveAdb:()=>"double",
  execAdb:async(_,args)=>{
   const s=args.join(' ');ops.push(s);
   if(s==='devices')return ok("FAKE_ONE device\nFAKE_TWO device");
   if(s.includes("date +%s"))return ok("100");
   if(s.includes("getprop"))return ok("34");
   if(s.includes("pm path"))return ok(pkg);
   if(s.includes("--list"))return ok([...ports].map(([a,b])=>"UsbFfs "+a+" "+b).join("\n"));
   if(s.includes("--no-rebind"))ports.set(args.at(-2),args.at(-1));
   if(s.includes("--remove"))ports.delete(args.at(-1));
   return ok()
  },
  execLiveKit:async()=>ok(),checkPort:async n=>n!==8081,
  runWithBackend:async cb=>cb(new URL("http://127.0.0.1:41000")),
  startMetro:async()=>({pid:5000,port:8081,stop:async()=>{}}),
  fileExists:()=>true,readFileSha256:async()=>"hash",expectedApkSha256:"hash",
  measureStep:async()=> "not_measured",
  onSigint:h=>{hooks.add(h);return()=>hooks.delete(h)}
 };
 const adb=deps.execAdb;
 deps.execAdb=async(a,b)=>b[0]==='devices'?ok("FAKE_ONE device"):adb(a,b);
 return {deps,adb,lines,ops,ports,path,interrupt}
}
{
 // AOSP client/commandline.cpp shell_command joins arguments with spaces.
 let result;
 const error=await p.prepareAppOnPhone("double",phone,"fake.apk",async(_,a)=>{
  if(a.includes("pm"))return ok(pkg);
  if(!a.includes("start"))return ok();
  const cmd=a.slice(3).join(" ");
  const shell=spawnSync("/bin/sh",["-c",'am() { printf "%s\\n" "$@"; }\n'+cmd],{env:{PATH:dir},encoding:"utf8"});
  result={status:shell.status,argv:shell.stdout.trim().split("\n")};
  return shell.status===0?ok():fail(shell.stderr)
 });
 check(901,{result,error},{result:{status:0,argv:["start","-a","android.intent.action.VIEW","-d",p.APP_LAUNCH_URL,p.APP_PACKAGE]},error:null});
}
{
 const r=rig();
 r.deps.measureStep=async()=>{r.ports.set("tcp:8081","tcp:9999");return "not_measured"};
 await run(start,r.deps);
 check(902,r.ports.get("tcp:8081")??null,"tcp:9999");
}
{
 const r=rig();
 writeRunNote(r.path,{version:1,startedAt:"previous",database:db});
 let resume,entered;
 const gate=new Promise(resolve=>resume=resolve),ready=new Promise(resolve=>entered=resolve);
 const slow=run(stop,{...r.deps,dropDatabase:async()=>{entered();await gate}});
 await ready;
 const fast=await run(stop,r.deps);
 let overwritten=false;
 if(fast===0){
  r.deps.measureStep=async()=>{
   resume();await slow;
   overwritten=readRunNote(r.path).note?.stopped===true;
   return "not_measured"
  };
  await run(start,r.deps)
 }
 resume();await slow;
 check(903,overwritten,false);
}
{
 const r=rig();
 r.deps.runWithBackend=async(cb,o)=>{o.onDatabasePlanned(db);await cb(new URL("http://127.0.0.1:41000"));throw Error("could not drop run-owned test database "+db)};
 await run(start,r.deps);
 if(r.ports.size||!r.lines.some(l=>l.includes("Leftover: Database")))throw Error("setup "+JSON.stringify(r.lines));
 // Another developer opens the app and forwards Metro after our successful phone cleanup.
 r.ports.set("tcp:8081","tcp:8081");r.ops.length=0;
 await run(stop,{...r.deps,readProcessStartTime:()=>null});
 check(904,r.ops.filter(s=>s.includes("force-stop")||s.includes("--remove")),[]);
}
{
 const r=rig();
 let presses=0;
 r.deps.execAdb=async(a,b)=>{
  if(b.includes("--list"))return ok(""); // Neither phone initially has a mapping.
  if(b.includes("pm"))return fail("");
  if(b.includes("install")&&b[1]==="FAKE_ONE"){r.interrupt();r.interrupt();presses=2}
  return r.adb(a,b)
 };
 await run({...start,proof:"b"},r.deps);
 if(presses!==2||!r.lines.some(l=>l.includes("Already stopping")))throw Error("did not interrupt step 6");
 check(905,r.ops.filter(s=>s.includes("am start")||s.includes("FAKE_TWO install")),[]);
}
{
 const calls=[];
 await p.prepareAppOnPhone("double",phone,"fake.apk",async(_,a)=>{
  calls.push(a);return a.includes("pm")?fail("error: device offline"):ok()
 });
 check(906,calls.some(a=>a.includes("install")),false);
}
{
 const r=rig();
 writeRunNote(r.path,{version:1,startedAt:"previous",untracked:[{label:"Backend",pid:3001}],database:db});
 await run(stop,{...r.deps,processExists:()=>true});
 check(907,r.ops.includes("drop"),false);
}
{
 const results=[];
 for(const row of ["UsbFfs tcp:30001 tcp:9000","UsbFfs tcp:9000 tcp:8081"])results.push(await p.verifyReversePortsFree("double",phone,async()=>ok(row)));
 check(908,results,[null,null])
}
{
 const r=rig();let t=100000;
 r.deps.nowMs=()=>t;
 r.deps.execAdb=async(a,b)=>{
  if(b.includes("date")){t+=11000;return ok(String(t/1000))}
  return b[0]==="devices"?ok("FAKE_ONE device"):r.adb(a,b)
 };
 await run(start,r.deps);
 check(909,r.lines.filter(x=>x.includes("clock")),[]);
}
{
 const r=rig();
 r.deps.startMetro=async()=>{throw Error("Metro exited before listening")};
 await run(start,r.deps);
 check(910,r.lines.some(l=>l.includes(METRO_LOG_PATH)&&l.includes("/home/")),false)
}
{
 const r=rig();
 // Make note writes fail after the last reverse-list check. A regular file cannot have children.
 const execute=r.deps.execAdb;
 let unrecorded=false;
 r.deps.execAdb=async(a,b)=>{
  if(b.includes("--list"))r.deps.notePath=join(r.path,"unwritable");
  if(b.includes("--no-rebind")&&!readRunNote(r.path).note.phones?.[0]?.reversePorts.length)unrecorded=true;
  return execute(a,b);
 };
 await run(start,r.deps);
 check(911,unrecorded,false)
}
{
 const r=rig();
 writeRunNote(r.path,{version:1,startedAt:"previous",backend:{pid:5001,startTime:"123",port:12345},database:db});
 const status=await run(stop,{...r.deps,readProcessStartTime:()=>null,processExists:()=>true});
 check(912,{status,closed:!!readRunNote(r.path).note.stopped,drop:r.ops.includes("drop")},{status:1,closed:false,drop:false});
}
{
 const r=rig(),execute=r.deps.execAdb;
 r.deps.execAdb=async(a,b)=>b.includes("curl")?{...fail("curl: inaccessible or not found"),code:127}:execute(a,b);
 await run(start,r.deps);
 check(913,r.lines.some(l=>l.includes("curl")),true);
}
