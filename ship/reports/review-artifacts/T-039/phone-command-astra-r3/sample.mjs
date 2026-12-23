// node data/phone-command-astra-r3/sample.mjs from worktree root. No real tools or signals.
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
const {stopFromNote}=await import("../../projects/yaarian/scripts/phone-test-stop.ts");
const {phoneSteps}=await import("../../projects/yaarian/scripts/phone-test-steps.ts");
const {CleanupStack}=await import("../../projects/yaarian/scripts/phone-test-cleanup.ts");
const {parseCliArgs}=await import("../../projects/yaarian/scripts/phone-call-test.ts");
const {filterLogLine}=await import("../../projects/yaarian/scripts/phone-test-filter.ts");
const {backendLeftoversFromError,formatBackendStepFailure}=await import("../../projects/yaarian/scripts/phone-call-test-messages.ts");
const {writeStoppedNote}=await import("../../projects/yaarian/scripts/phone-test-cleanup.ts");
const {readFileSync}=await import("node:fs");
for(const arg of ["a","b"])check("proof "+arg,parseCliArgs(["--proof",arg]).proof,arg);
const a=rig();
check("empty stop",await stopFromNote(a.d),0);
for(const state of ["none","unauthorized","no permissions","offline"]){
 const res=await p.checkPhones("double",2,async()=>yes(state==="none"?"":"DOUBLE_A\t"+state),()=>100000);
 console.log(state,res.error);
}
for(const how of ["first","second","crash","reboot"]){
 const r=rig(),note={version:1,startedAt:how,livekitStarted:true,livekitOwner:"d".repeat(32),database:db,
 metro:{pid:5555,startTime:"123",port:8081},backend:{pid:5556,startTime:"123",port:41000}};
 const {phones}=await p.checkPhones("double",2,r.d.execAdb,r.d.nowMs),innerCleanup=new CleanupStack();
 const steps=phoneSteps({adb:"double",phones,phoneRecords:new Map(),note,saveNote(){writeRunNote(r.path,note);return true},backendBase:base,options:start,deps:r.d,say:r.d.print,innerCleanup,cleanupTimeoutMs:75000,signal:new AbortController().signal});
 if(how==="first")r.on=s=>s.includes("pm list")?yes():undefined;
 for(const step of steps)check(how+" "+step.name,await step.run(),null);
 check(how+" setup",[r.ops.filter(s=>s.includes(" install ")).length,r.ops.filter(s=>s.includes(p.APP_LAUNCH_URL)).length,JSON.stringify(r.note()).includes("DOUBLE_")],[how==="first"?2:0,2,false]);
 if(how==="first"||how==="second"){check(how+" cleanup",[(await innerCleanup.runAll()).length,r.ports.DOUBLE_A.size,r.ports.DOUBLE_B.size],[0,0,0]);continue}
 r.d.readProcessStartTime=()=>"999";
 if(how==="reboot"){r.ports.DOUBLE_A.clear();r.ports.DOUBLE_B.clear();r.on=s=>s==="devices"?yes():undefined}
 const code=await stopFromNote(r.d),n=r.ops.length,again=await stopFromNote(r.d);
 check(how+" recovery",[code,r.ops.includes("SIGTERM"),r.ops.includes("drop"),r.note().stopped,again,r.ops.length-n],[0,false,true,true,0,0]);
}
for(const input of ["DOUBLE_A","token=abc123","@handle123","/home/example/scratch","10.2.3.4"])check("filter",filterLogLine(input,["DOUBLE_A"])?.includes(input)??false,false);
// Feed an ambiguous outcome into the database unit. The server commits, then the reply is lost.
{
 const file=readFileSync(new URL("../../projects/yaarian/scripts/e2e-backend.ts",import.meta.url),"utf8");
 const start=file.indexOf("await options.onDatabasePlanned"),end=file.indexOf("const launcher =",start);
 const r=rig(),state={created:false},options={onDatabasePlanned:n=>r.seed({database:n})};
 const createAdmin=()=>({connect:async()=>{},query:async()=>{state.created=true;throw Error("connection lost")}});
 const invoke=Function("options","namespace","createAdmin",`return (async()=>{let database,admin,adminUrl,adminLost;const storage={DATABASE_URL:"http://localhost"};try{${file.slice(start,end)}}catch(error){return {database,error}}})();`);
 const {error,database}=await invoke(options,db,createAdmin);
 const left=backendLeftoversFromError(error,db);
 const main=readFileSync(new URL("../../projects/yaarian/scripts/phone-call-test.ts",import.meta.url),"utf8");
 const finish=main.slice(main.indexOf("if (allLeftovers.length > 0)"),main.indexOf("unsubscribeSigint();"));
 if(!database)Function("allLeftovers","noteWritten","writeStoppedNote","deps","note","say",finish)(left,true,writeStoppedNote,r.d,r.note(),r.d.print);
 console.log("1345",formatBackendStepFailure(error),{created:state.created,dropScheduled:!!database,left,after:r.note()});
 check("1345 keep pending",r.note().database===db,true);
}
{
 const r=rig();r.seed({livekitStarted:true,livekitOwner:"a".repeat(32)});
 r.d.execLiveKit=async()=>({...no(),stderr:"WARNING: saved log contains 1 line(s) matching a token — do not share this file: example\nERROR: docker stop did not finish; container 123456abcdef may still run. Run stop again."});
 await stopFromNote(r.d);
 check("1346 warning when stop fails",r.lines.some(l=>l.includes("do not share")),true);
}
