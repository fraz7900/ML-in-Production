// node data/phone-command-astra-r3/checks.mjs from worktree root. No real tools or signals.
import {mkdtempSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {join} from "node:path";
import {spawnSync} from "node:child_process";
import {isDeepStrictEqual} from "node:util";
const dir=mkdtempSync(fileURLToPath(new URL("./cases-",import.meta.url)));
Object.assign(process.env,{TMPDIR:dir,TSX_DISABLE_CACHE:"1",PHONE_TEST_LOCK_FILE:join(dir,"lock"),PHONE_TEST_OWNER_FILE:join(dir,"owner")});
const {register}=await import("../../projects/yaarian/node_modules/tsx/dist/esm/api/index.mjs");
register();
const {runPhoneCallTest:run,ADB_CLEANUP_TIMEOUT_MS,ADB_CALL_TIMEOUT_MS}=await import("../../projects/yaarian/scripts/phone-call-test.ts");
const p=await import("../../projects/yaarian/scripts/phone-test-phones.ts");
const {writeRunNote,readRunNote}=await import("../../projects/yaarian/scripts/phone-test-cleanup.ts");
const db="yaarian_e2e_"+"b".repeat(24),start={mode:"run",proof:"b",apkPath:"fake.apk"},stop={mode:"stop"};
const phone={serial:"DOUBLE_A",index:1},salt="1".repeat(32);
const yes=(stdout="")=>({ok:true,code:0,stdout,stderr:""});
const no=(code=1)=>({ok:false,code,stdout:"",stderr:"offline DOUBLE_A"});
const present=yes("package:"+p.APP_PACKAGE+"\r\n");
const base=new URL("http://127.0.0.1:41000");
function check(id,got,want){
 const pass=isDeepStrictEqual(got,want);
 console.log(id,pass?"PASS":"FAIL",JSON.stringify(got),pass?"":"expected "+JSON.stringify(want));
 if(!pass) process.exitCode=1;
}
// Independent adb shell parser. Replace Android commands with shell functions.
function shell(args){
 const script=["am","getprop","pm","date","curl"].map(name=>name+'() { printf "%s\\n" '+name+' "$@"; }').join("\n")+
 '\nsleep() { :; }\ntoybox() { printf "%s\\n" toybox "$@"; while IFS= read -r line; do printf "%s\\n" "$line"; done; }\n'+args.join(" ");
 const out=spawnSync("/bin/sh",["-c",script],{env:{PATH:dir},encoding:"utf8",input:""});
 if(out.status!==0) throw Error(out.stderr);
 return out.stdout.slice(0,-1).split("\n");
}
function rig(){
 const path=join(mkdtempSync(join(dir,"run-")),"note");
 const lines=[],ops=[],hooks=new Set(),ports={DOUBLE_A:new Map(),DOUBLE_B:new Map()};
 const r={path,lines,ops,ports,interrupt(){for(const h of hooks) h()},note:()=>readRunNote(path).note,
 seed:extra=>writeRunNote(path,{version:1,startedAt:"old",...extra})};
 const d=r.d={notePath:path,env:{},print:s=>lines.push(s),nowMs:()=>100000,
 readProcessStartTime:()=>"123",processExists:()=>false,killProcess:(_,sig)=>{ops.push(sig);return true},
 dropDatabase:async()=>{ops.push("drop")},resolveAdb:()=>"standin",
 execAdb:async(_,a)=>{
  const [,serial,verb,option]=a;
  const words=verb==="shell"?[...a.slice(0,3),...shell(a.slice(3))]:a;
  const s=words.join(" ");ops.push(s);
  const override=await r.on?.(s,words);if(override)return override;
  if(s==="devices")return yes("List of devices attached\nDOUBLE_A\tdevice\nDOUBLE_B\tdevice\n");
  if(option==="date")return yes("100");
  if(option==="getprop")return yes("34");
  if(option==="pm")return present;
  if(option==="--list")return yes([...ports[serial]].map(([k,v])=>"UsbFfs "+k+" "+v).join("\n"));
  if(option==="--no-rebind"){
   if(ports[serial].has(a[4]))return no();
   ports[serial].set(a[4],a[5]);
  }
  if(option==="--remove"&&!ports[serial].delete(a[4]))return no();
  return yes();
 },
 execLiveKit:async cmd=>{ops.push("lk "+cmd);return yes()},checkPort:async port=>port!==8081,
 runWithBackend:async(cb,o)=>{await o.onDatabasePlanned(db);ops.push("create");o.onProcessPlanned();await o.onProcessStarted(4101);await cb(base);
 if(r.failDB)throw Error("could not drop run-owned test database "+db)},
 startMetro:async o=>{ops.push("metro");o.onProcessStarted(4102);return {pid:4102,port:8081,stop:async()=>{}}},
 fileExists:()=>true,readFileSha256:async()=>"hash",expectedApkSha256:"hash",measureStep:async()=>"not_measured",
 onSigint:h=>{hooks.add(h);return()=>hooks.delete(h)}};
 r.retry=()=>run(stop,{...d,readProcessStartTime:()=>null});
 return r;
}
{
 const r=rig();let argv;
 r.on=(s,w)=>{if(s.includes("am start"))argv=w.slice(3)};
 r.d.measureStep=async()=>{r.ports.DOUBLE_A.set("tcp:8081","tcp:9999");return "not_measured"};
 const code=await run(start,r.d);
 if(code!==2)console.log(r.lines,r.ops);
 check(901,[code,argv,r.ops.filter(s=>s.includes("am start")).length,r.lines.some(l=>l.includes("DOUBLE_"))],
 [2,["am","start","-a","android.intent.action.VIEW","-d",p.APP_LAUNCH_URL,p.APP_PACKAGE],2,false]);
 check(902,[...r.ports.DOUBLE_A],[["tcp:8081","tcp:9999"]]);
}
{
 const r=rig(),gate=Promise.withResolvers(),entered=Promise.withResolvers();
 r.seed({database:db});
 const first=run(stop,{...r.d,dropDatabase:async()=>{entered.resolve();await gate.promise}});
 await Promise.race([entered.promise,first.then(()=>{throw Error(JSON.stringify(r.lines))})]);
 const second=await run(stop,r.d),other=await run(start,r.d);
 gate.resolve();
 check(903,[second,other,await first,r.ops,r.note().stopped],[1,1,0,[],true]);
}
{
 const r=rig();r.failDB=true;await run(start,r.d);
 const pending=r.note().phones.map(x=>[x.appOpened,x.reversePorts.length]);
 r.ports.DOUBLE_A.set("tcp:8081","tcp:8081");r.ops.length=0;
 check(904,[pending,await r.retry(),r.ops.filter(s=>/force-stop|--remove/.test(s))],[[[false,0],[false,0]],0,[]]);
}
{
 const r=rig();
 r.on=s=>{if(s.includes("pm list"))return yes();if(s.includes("DOUBLE_A install")){r.interrupt();r.interrupt()}};
 await run(start,r.d);
 check(905,[r.lines.some(l=>l.includes("Already stopping")),r.ops.filter(s=>/am start| install|DOUBLE_B shell (am|pm)/.test(s))],[true,["-s DOUBLE_A install fake.apk"]]);
}
{
 const results=[];
 for(const listing of [no(),yes("Error: service unavailable"),present,yes(),yes("package:"+p.APP_PACKAGE+".other")]){
  const r=rig();r.on=s=>s.includes("pm list")?listing:undefined;
  const err=await p.prepareAppOnPhone("double",phone,"x",r.d.execAdb);
  results.push([!!err,r.ops.some(s=>s.includes(" install"))]);
 }
 check(906,results,[[true,false],[true,false],[false,false],[false,true],[false,true]]);
}
for(const reads of [-1,0,1]){
 const r=rig();let n=0,t=0;
 r.seed({database:db,...(reads<0?{untracked:[{label:"Backend",pid:4101}]}:{backend:{pid:4101,startTime:"123",port:0}})});
 const code=await run(stop,{...r.d,processExists:()=>true,readProcessStartTime:()=>n++<reads?"123":null,sleep:async()=>{},nowMs:()=>t+=6000});
 check(reads<0?907:"912."+reads,[code,!!r.note().stopped,r.ops],[1,false,reads===1?["SIGTERM"]:[]]);
}
{
 const list=row=>p.verifyReversePortsFree("double",phone,async()=>yes("UsbFfs "+row+"\r\n"));
 check(908,[await list("tcp:30001 tcp:9000"),await list("tcp:9000 tcp:8081"),/8081.*phone 1.*unplug/.test(await list("tcp:8081 tcp:9000"))],[null,null,true]);
}
{
 const results=[];
 for(const [delay,offset] of [[0,0],[11000,0],[0,-11]]){
  const r=rig();let now=100000;
  r.on=s=>{if(s.includes("getprop"))now+=11000;if(s.includes("date")){now+=delay;return yes(String(now/1000+offset))}};
  const result=await p.checkPhones("double",2,r.d.execAdb,()=>now);
  results.push(result.phones?.length??(result.error.includes("too slow")?"slow":result.error.includes("clock")?"clock":"other"));
 }
 check(909,results,[2,"slow","clock"]);
}
for(const reason of ["exited before listening","did not become ready"]){
 const r=rig();r.d.startMetro=async()=>{throw Error("Metro "+reason)};
 await run(start,r.d);
 check(910,r.lines.some(l=>l.includes("Check data/phone-test-metro.log")&&!l.includes("/home/")),true);
}
for(const trigger of ["DOUBLE_A reverse --list","DOUBLE_B shell curl"]){
 const r=rig();r.on=s=>{if(s.includes(trigger))r.d.notePath=join(r.path,"bad")};
 const code=await run(start,r.d);
 check(911,[code,r.lines.some(l=>l.includes("nothing new")),r.ops.some(s=>trigger.includes("list")?s.includes("--no-rebind"):s.includes("pm list")),r.ports.DOUBLE_A.size+r.ports.DOUBLE_B.size],[1,true,false,0]);
}
for(const status of [200,503]){
 const r=rig();let request;
 r.on=(s,w)=>{if(s.includes("curl"))return no(127);if(s.includes("toybox")){request=w.slice(-3).join("\n")+"\n";return yes("HTTP/1.0 "+status+" response\r\n\r\n")}};
 const result=await p.checkPhoneHealth("double",phone,r.d.execAdb);
 check(913,[request,result===null?"ok":result.includes("no curl")?"diagnosed":"other"],["GET /health HTTP/1.0\r\nHost: 127.0.0.1\r\n\r\n",status===200?"ok":"diagnosed"]);
}
// Recovery looks up the whole list once. Change a later mapping during a previous removal.
{
 const r=rig(),ports=r.ports.DOUBLE_A;
 const reversePorts=[3000,8081].map(phonePort=>({phonePort,hostPort:phonePort===3000?41000:8081}));
 r.seed({phoneSalt:salt,phones:[{fingerprint:p.phoneFingerprint(salt,phone.serial),appOpened:false,reversePorts}]});
 ports.set("tcp:3000","tcp:41000").set("tcp:8081","tcp:8081");
 r.on=s=>{if(s.endsWith("--remove tcp:3000"))ports.set("tcp:8081","tcp:9999")};
 const code=await r.retry();
 check(1181,[code,ports.get("tcp:8081")??"gone",r.ops.filter(s=>s.includes("--remove"))],[0,"tcp:9999",["-s DOUBLE_A reverse --remove tcp:3000"]]);
}
// A read-only lookup is the only setup action on the app. No launch to undo.
for(const why of ["offline","interrupt"]){
 const r=rig();r.on=s=>{if(s.includes("pm list")){if(why==="offline")return no();r.interrupt()}};
 await run(start,r.d);
 check("1182 "+why,[r.ops.some(s=>s.includes("pm list")),r.ops.filter(s=>/shell am | install /.test(s))],[true,[]]);
}
// Fire just the 75s cleanup deadline, without waiting in wall time.
// A 45s list and a 45s remove each fit under adb's 60s command limit.
{
 const r=rig(),late=Promise.withResolvers(),timer=globalThis.setTimeout;
 let expire,hit=false;
 globalThis.setTimeout=(fn,ms,...args)=>{
  if(ms===ADB_CLEANUP_TIMEOUT_MS)expire=fn;
  return timer(fn,ms,...args);
 };
 r.on=s=>{
  if(s.endsWith("DOUBLE_A reverse --remove tcp:3000")){
   hit=true;expire();return late.promise;
  }
 };
 let first;
 try{first=await run(start,r.d)}finally{globalThis.setTimeout=timer}
 r.on=undefined;
 const retry=await r.retry();
 let changed,oldPortCount;
 r.d.measureStep=async()=>{
  const before=r.note();
  late.resolve(yes());
  await new Promise(done=>setImmediate(done));
  const after=r.note();
  changed=after.livekitOwner!==before.livekitOwner;
  oldPortCount=after.phones.flatMap(x=>x.reversePorts).length;
  return "not_measured";
 };
 const next=await run(start,r.d);
 check(1183,[ADB_CALL_TIMEOUT_MS,ADB_CLEANUP_TIMEOUT_MS,hit,first,retry,next,changed,oldPortCount],[60000,75000,true,1,0,2,false,8]);
}
// Exactly the app-intent write fails. Later writes work, and only the DB drop fails.
{
 const r=rig();r.failDB=true;
 r.on=s=>{if(s.includes("DOUBLE_B shell curl")){
  let once=true;
  Object.defineProperty(r.d,"notePath",{get(){if(once){once=false;return join(r.path,"bad")}return r.path}});
 }};
 const first=await run(start,r.d);
 const opened=r.note().phones.map(x=>x.appOpened);
 const attempts=r.ops.filter(s=>/shell (pm|am)/.test(s));
 r.ops.length=0;
 const retry=await r.retry();
 check(1184,[first,attempts,opened,retry,r.ops.filter(s=>s.includes("force-stop"))],[1,[],[false,false],0,[]]);
}
// Check the broader "nothing new" language in the fix brief at earlier boundaries.
for(const port of [6379,8081]){
 const r=rig();
 r.d.checkPort=async n=>{if(n===port)r.interrupt();return n!==8081};
 await run(start,r.d);
 check("905 port "+port,[r.lines.includes("Stopping on Ctrl-C ..."),r.ops.includes(port===6379?"create":"metro")],[true,false]);
}
{
 const r=rig();
 r.d.checkPort=async n=>{if(n===6379)r.d.notePath=join(r.path,"bad");return n!==8081};
 await run(start,r.d);
 check("911 database",[r.lines.some(l=>l.includes("Could not write")),r.ops.filter(s=>/^(create|metro)$/.test(s))],[true,[]]);
}
