// node data/phone-command-astra-r3/units.mjs from worktree root. No real tools or signals.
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
const {phoneSteps}=await import("../../projects/yaarian/scripts/phone-test-steps.ts");
const {CleanupStack}=await import("../../projects/yaarian/scripts/phone-test-cleanup.ts");
const {stopFromNote}=await import("../../projects/yaarian/scripts/phone-test-stop.ts");
const {createDefaultDeps}=await import("../../projects/yaarian/scripts/phone-call-test.ts");
function fixture(two=false,backendBase=base,priorPath) {
 const r=rig(), note={version:1,startedAt:"A"}, cleanup=new CleanupStack(), c=new AbortController();
 if(priorPath){r.path=priorPath;r.d.notePath=priorPath;r.note=()=>readRunNote(priorPath).note}
 r.cancel=()=>c.abort();r.state=note;r.end=()=>cleanup.runAll();r.stop=()=>stopFromNote(r.d);
 const saveNote=()=>{if(r.fail){r.fail=false;return false}writeRunNote(r.path,note);return true};
 [r.map,r.app]=phoneSteps({adb:"double",phones:two?[phone,{serial:"DOUBLE_B",index:2}]:[phone],phoneRecords:new Map(),note,saveNote,
 backendBase,options:start,deps:r.d,say:r.d.print,innerCleanup:cleanup,cleanupTimeoutMs:75000,signal:c.signal});
 return r;
}
for(const why of ["interrupt","write","offline","install","before launch","map"]){
 const r=fixture(true);
 r.on=s=>{
  if(why==="map"&&s.includes("reverse --list")) r.fail=true;
  if(s.includes("pm list")){
   if(why==="offline")return no();
   if(why==="install")return yes();
   if(why==="interrupt")r.cancel();
   if(why==="write")r.fail=true;
  }
  if(why==="install"&&s.includes(" install ")){r.cancel();r.cancel()}
  if(why==="before launch"&&s.includes("am force-stop"))r.fail=true;
 };
 if(!await r.map.run())await r.app.run();
 r.on=undefined;await r.end();r.seed(r.state);await r.stop();
 check("905/911/1182/1184 "+why,[r.ops.filter(s=>/shell am | install /.test(s)).length,r.state.phones.some(x=>x.appOpened||x.reversePorts.length>0),r.ports.DOUBLE_A.size], [why==="before launch"?2:why==="install"?2:0,false,0]);
}
for(const stream of ["stdout","stderr"]){
 const r=fixture();r.on=s=>s.includes("am start")?{...yes(),[stream]:"Starting\r\nError: Activity not started\r\n"}:undefined;
 await r.map.run();const err=await r.app.run();await r.end();
 check("1161 "+stream,[r.ops.some(s=>s.includes("--user current")),err?.includes("did not open")],[true,true]);
}
{
 const r=fixture();r.on=s=>s.includes("pm list")?yes():s.includes(" install ")?{...no(),timedOut:true}:undefined;
 await r.map.run();const err=await r.app.run();await r.end();
 const timeouts=[],timer=globalThis.setTimeout;
 globalThis.setTimeout=(fn,ms,...args)=>{timeouts.push(ms);return timer(fn,ms,...args)};
 const d=createDefaultDeps();
 try{await d.execAdb("/bin/true",["-s","DOUBLE_A","install","a.apk"]);await d.execAdb("/bin/true",["devices"])}finally{globalThis.setTimeout=timer}
 check(1162,[r.lines[0]?.includes("minutes"),err?.includes("5 minutes"),timeouts],[true,true,[300000,60000]]);
}
for(const fail of [false,true]){
 const r=fixture();await r.map.run();let n=0;
 r.on=s=>{if(s.includes("--remove tcp:3000"))r.ports.DOUBLE_A.set("tcp:8081","tcp:9999");if(s.includes("--list")&&++n===2&&fail)return no()};
 const code=await r.stop();check("1181 "+fail,[code,r.ports.DOUBLE_A.get("tcp:8081"),r.note().phones?.[0].reversePorts.length??0],[fail?1:0,"tcp:9999",fail?3:0]);
}
for(const wait of ["force-stop","--list","--remove"]){
 const r=fixture(),late=Promise.withResolvers(),timer=globalThis.setTimeout;
 await r.map.run();await r.app.run();let expire,hit=false;
 globalThis.setTimeout=(fn,ms,...args)=>{if(ms===75000)expire=fn;return timer(fn,ms,...args)};
 r.on=s=>{if(s.includes(wait)&&!hit){hit=true;expire();return late.promise}};
 const left=await r.end();globalThis.setTimeout=timer;
 r.seed({startedAt:"B"});const sent=r.ops.length;
 late.resolve(yes("UsbFfs tcp:17881 tcp:17881"));await new Promise(done=>setImmediate(done));
 check("1163/1183 "+wait,[hit,left.length,r.ops.length-sent,r.note().startedAt],[true,1,0,"B"]);
}
export {fixture,yes,no,writeRunNote,check,db,stopFromNote};
