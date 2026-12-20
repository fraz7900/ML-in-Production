// Node 24, repo root. Real action, GET and mint handlers from 36d17bf.
// Synthetic valid requests, fake storage, provisioning fault and stub signing.
// Exit 1 on missing recovery trigger. Account-wide replay and mint are baseline observations.
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import assert from "node:assert/strict";
const read = path => readFileSync("projects/yaarian/services/backend/src/"+path+".ts","utf8");
function load(path, start, name, deps, end) {
  const src = read(path);
  const code = src.slice(src.indexOf(start), end ? src.indexOf(end) : undefined);
  return Function(...Object.keys(deps),stripTypeScriptTypes(code,{mode:"transform"})
    .replaceAll("export ","")+"\nreturn "+name)(...Object.values(deps));
}
const now = new Date();
const row = {id:1, caller:2, callee:3, friendship_id:4, state:"ringing",
  created_at:now,ring_expires_at:new Date(+now+60000)};
const accounts = new Map([2,3].map(id=>[id,{status:"active",receive_calls:true,quiet_hours:null,declared_adult:true}]));
const auth = load("auth/routes","export function viewer","viewer",{
  authenticate:async (_,token)=>({accountId:3,tokenHash:token})
},"export function registerAuth");
const status = load("app","function safeStatusCode","safeStatusCode",{},"export function buildApp");
let committed = false, fault = true;
const one = async (_,sql,args) => {
  if (sql.startsWith("SELECT * FROM calls")) return {...row};
  if (sql.includes("FROM friendships")) return {account_a:2,account_b:3,removed_at:null};
  if (sql.includes("UPDATE calls SET state")) {
    Object.assign(row,{state:args[1],accepted_at:now});
    return {...row};
  }
  if (sql.includes("INSERT INTO call_participants")) return {identity:5};
  throw Error("unexpected query");
};
const change = async (_,op) => {
  if (committed && fault) { fault=false; throw Error("pool connection timeout"); }
  const result = await op({query:async()=>{}},()=>{});
  committed = true;
  return result;
};
const common = { viewer:auth, change, one, param:r=>(r.params ?? r.body).callId, CallId:{}, dbNow:()=>now,
  lockAccounts:()=>accounts, warmUp:()=>true, otherFriend:()=>3, consents:()=>new Set([2,3]),
  blocked:()=>false, newOpaqueId:()=>5, pendingProvisioning:()=>null };
const calls = load("calls/routes","export interface CallRow",
  "{registerCalls,callDeadline,expireCall,lockCall,relationship}",{...common,
    Call:{parse:x=>x}, CallAction:{}, parse:(_,x)=>x, requireSame:assert.equal,
    isWithinQuietHours:()=>false,callRingEligibility:()=>({eligible:true})});
const rooms = load("rooms/routes","export function registerRooms","registerRooms",{
  ...common,...calls, roomTokenEligibility:()=>({eligible:true}),RoomParticipantClaims:{parse:x=>x},
  roomTokenResponseSchema:()=>({parse:x=>x}), TrackSource:{MICROPHONE:1},
  AccessToken:class { addGrant(){} toJwt(){return "."+Buffer.from(JSON.stringify({exp:this.ttl})).toString("base64url")+".";} }});
const app = {post(path,fn){this[path.split("/").at(-1)] = fn;},get(_,fn){this.read=fn;}};
const services = {config:{CALL_MAX_DURATION_MINUTES:10,LIVEKIT_TOKEN_TTL_SECONDS:30},
  media:{probe:()=>Promise.resolve({nonce:1})},rate:{check:()=>{}}};
calls.registerCalls(app,services);
rooms(app,services);
const req = n=>({headers:{authorization:"Bearer "+n},body:{callId:1,action:"accept"}});
const failure = await app.actions(req(1)).catch(e=>e);
assert.equal(failure.message,"pool connection timeout");
assert.equal(status(failure),500);
const after = await app.read(req(1));
assert.equal(after.state,"accepted");
// Simulate background room settlement. No call.accepted delivery to this socket.
Object.assign(row,{room_ready_at:now,room_provisioned_once:true});
const replay = await app.actions(req(2));
assert.equal(replay.state,"accepted");
const mint = await app.token({headers:req(2).headers,params:{callId:1},get body(){return undefined}},
  {header(){return this;},send(v){return !!v.token;}}).catch(e=>{throw e;});
assert.equal(mint,true);
console.log({status:status(failure),get:after.state,otherReplay:replay.state,otherMint:mint});
// Design lines 100-102, before the deadline with live intent. No hint or app lifecycle change.
const recover = ["timeout","transport loss",503].includes(status(failure));
assert.ok(recover,"committed accept with a 500 has no specified recovery GET");
