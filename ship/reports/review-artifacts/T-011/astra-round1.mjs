// From projects/yaarian after npm run build:shared, node --import tsx /path/to/astra-round1.mjs
// Optional argument selects one finding ID. All inputs synthetic. No network, real child or database.
import { createRequire, syncBuiltinESMExports } from "node:module";
import { pathToFileURL } from "node:url";
import { EventEmitter } from "node:events";
import { randomBytes } from "node:crypto";
import childProcess from "node:child_process";
import net from "node:net";
import { inspect } from "node:util";
const root = pathToFileURL(process.cwd() + "/");
const req = createRequire(root);
const shared = await import(pathToFileURL(req.resolve("@yaarian/shared")));
const { HttpClient, parsePrivate } = await import(new URL("scripts/e2e-client.ts",root));
const { inspectToken } = await import(new URL("scripts/e2e-token.ts",root));
const { assertPrivate } = await import(new URL("scripts/e2e-privacy.ts",root));
let failed=0;
const check=(id, label, pass)=>{
  if (process.argv[2] && id!==process.argv[2]) return;
  console.log(pass?"PASS":"FAIL",id,label);
  if(!pass) failed++;
};
const rejects=fn=>{try{fn();return false;}catch{return true;}};
const id=prefix=>prefix+"_"+"x".repeat(22);
const session="yr1_"+randomBytes(32).toString("base64url");
const callId=id("call"), handle="chaiowl", identity=id("cp"), account=id("acct");
const exp=1800000000;
process.env.LIVEKIT_API_KEY="devkey";
const encode=o=>Buffer.from(JSON.stringify(o)).toString("base64url");
function fixture(ttl,extra={},more={}) {
  const body={iss:"devkey",name:handle,sub:identity,exp,nbf:exp-ttl,
    video:{room:callId,roomJoin:true,canPublish:true,canSubscribe:true,canPublishData:false,
      canPublishSources:["microphone"],...more},...extra};
  const token=[encode({alg:"HS256"}),encode(body),"fixture"].join(".");
  const access={token,serverUrl:"ws://localhost:7880",expiresAt:new Date(exp*1000).toISOString()};
  return ()=>inspectToken(parsePrivate(shared.roomTokenResponseSchema({allowLocalDev:true}),access,"token"),callId,handle,[account]);
}
for(const ttl of [-1,0,1,60,61,600,601]){
  const expected=ttl>=1&&ttl<=60;
  check("F-T-011-1","inspector enforces 1..60 at "+ttl,!rejects(fixture(ttl))===expected);
  const valid=shared.RoomParticipantClaims.safeParse({room:callId,identity,name:handle,canPublishAudio:true,
    canPublishVideo:false,canPublishData:false,ttlSeconds:ttl}).success;
  check("F-T-011-6","shared claims enforce 1..60 at "+ttl,valid===expected);
}
for(const key of ["metadata","attributes","realName","deviceModel","location","extra"]){
  check("controls","JWT rejects "+key,rejects(fixture(60,{[key]:"test"})));
}
check("controls","JWT rejects nested unknown",rejects(fixture(60,{}, {extra:true})));
check("controls","JWT rejects mismatched name",rejects(fixture(60,{name:"Jane_Smith"})));
check("controls","JWT rejects account ID",rejects(fixture(60,{iss:account})));
const safeError=fn=>{try{fn();return false;}catch(e){return ![session,".fixture","eyJhbGci"].some(x=>inspect(e,{depth:8}).includes(x));}};
check("controls","failure does not expose session or JWT",safeError(fixture(60,{metadata:session})));
let offered,wsUrl;
globalThis.WebSocket=class extends EventTarget {
  static OPEN=1; readyState=1; protocol="yaarian.v1";
  constructor(url,protocols){super(); wsUrl=url.href; offered=protocols;}
  close(){}
};
const client=new HttpClient(new URL("http://127.0.0.1:4000"),session);
const stream=client.events();
check("controls","websocket URL has no session",wsUrl==="ws://127.0.0.1:4000/v1/events");
check("F-T-011-2","offers fixed protocol then credential",Array.isArray(offered)&&offered.length===2&&offered[0]==="yaarian.v1"&&offered[1]===session);
check("F-T-011-2","accepts fixed protocol selection",!rejects(()=>stream.assertHealthy()));
const event=text=>({v:1,type:"chat.message",eventId:id("evt"),message:{id:id("msg"),friendshipId:id("fshp"),
  from:account,text,sentAt:"2026-12-18T01:02:03Z"}});
const parse=x=>parsePrivate(shared.ServerEvent,x,"frame");
check("controls","clean event passes",!rejects(()=>parse(event("hello"))));
for (const [label,value] of Object.entries({email:"probe@example.org",phone:"+1 (202) 555-0123",v4:"192.0.2.1",
    v6:"2001:db8:0:0:0:0:0:1",mapped:"::ffff:192.0.2.1",compact:"::1",brackets:"[2001:db8::3]:443",
    unspecified:"::",scope:"fe80::1%eth0",prefixed:"ip:2001:db8::1",suffix:"2001:db8::1: hello",
    sentence:"Host:fe80::abcd",keyValue:"ip:::1"})){
  if(!shared.ServerEvent.safeParse(event(value)).success) throw Error("invalid control event");
  check("F-T-011-3","strict frame rejects "+label,rejects(()=>parse(event(value))));
}
for(const key of ["realName","real_name","deviceModel","timeZone","ip","email","location","userAgent","deviceId","lat","lon","unknown"]){
  const frame=event("hello");frame.message[key]="Example Value";
  check("controls","strict frame rejects "+key,rejects(()=>parse(frame)));
  if(key!=="unknown") check("F-T-011-7","standalone assertion rejects "+key,rejects(()=>assertPrivate(frame,"frame")));
}
// Keep all network and lifecycle effects in memory. Simulate a healthy service.
let options, seen=[], sent=false;
net.createServer=()=>Object.assign(new EventEmitter(),{
  listen(){queueMicrotask(()=>this.emit("listening"));},address(){return {port:4000};},close(cb){cb();}
});
childProcess.spawn=(_bin,_args,opts)=>{
  options=opts;
  return Object.assign(new EventEmitter(),{pid:1,exitCode:null,signalCode:null,kill(){this.emit("exit");}});
};
syncBuiltinESMExports();
globalThis.fetch=async (url,opts)=>{
  seen.push(url.origin);
  sent ||=opts.headers.get("authorization")==="Bearer "+session;
  return Response.json({ok:true});
};
const {withBackend}=await import(new URL("scripts/e2e-backend.ts",root));
delete process.env.YAARIAN_E2E_BASE_URL;
const env={DATABASE_URL:"postgresql://127.0.0.1:5432/shared",REDIS_URL:"redis://127.0.0.1:6379",REDIS_PREFIX:"shared",DEPLOY_ENV:"development"};
Object.assign(process.env,env);
await withBackend(async()=>{});
check("F-T-011-4","dedicated child database",!!options?.env.DATABASE_URL&&options.env.DATABASE_URL!==env.DATABASE_URL);
check("F-T-011-4","child does not inherit shared Redis namespace",!!options?.env.REDIS_PREFIX&&options.env.REDIS_PREFIX!==env.REDIS_PREFIX);
check("controls","test overrides",options?.env.WARMUP_MIN_MESSAGES_EACH==="2"&&options.env.CALL_RING_TIMEOUT_SECONDS==="2"&&options.env.WARMUP_MIN_AGE_HOURS==="24");
seen=[];
process.env.YAARIAN_E2E_BASE_URL="http://backend.invalid";
try { await withBackend(async()=>{}); } catch {}
check("F-T-011-5","external non-loopback origin rejected before fetch",seen.length===0);
for(const path of ["//other.invalid/test","https://other.invalid/test"]){
  seen=[];sent=false;
  try{await client.request({method:"GET",path},shared.ServerEvent);}catch{}
  check("F-T-011-5","no cross-origin request or bearer for "+path,seen.length===0&&!sent);
}
process.exitCode=failed?1:0;
for (const path of ["//other.invalid/test","https://other.invalid/test"]){
  seen=[]; sent=false;
  try { await client.request({method:"GET",path},shared.ServerEvent); } catch {}
  if (!process.argv[2]||process.argv[2]==="F-T-011-5")
    console.log("mock fetch",path,"foreign origin",seen.some(url=>url.endsWith("other.invalid")),"bearer present",sent);
}
