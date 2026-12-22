import { it, expect } from "vitest";
import { PairLockScenario, idleMedia } from "./pair-lock-harness.js";
import { isolatedDatabase } from "./test-db.js";
import { HttpError } from "./http.js";
it("reply codes",async()=>{
  const suite=await isolatedDatabase();
  let room:{sid:string;nonce:string}|null=null, count=0;
  const s=new PairLockScenario(suite,{CALL_RING_TIMEOUT_SECONDS:60},{...idleMedia,
    open:async(_,nonce)=>{room={sid:"sid",nonce};return "sid"},probe:async()=>room,
    occupied:async()=>{ if(++count===1)return true;throw new HttpError(503,"internal") }});
  try{
    const [a,b]=await s.users(2), role=s.role("setup");
    const friendshipId=await s.callEnabled(a!,b!);
    const post=()=>s.send(role,"POST","/v1/calls",a,{friendshipId});
    const first=await post();
    expect(first.statusCode).toBe(201);
    const callId=first.json().id;
    expect((await s.send(role,"POST",`/v1/calls/${callId}/actions`,b,{callId,action:"accept"})).statusCode).toBe(200);
    const code=async()=>{const r=await post();return [r.statusCode,r.json().error]};
    expect(await code()).toEqual([409,"conflict"]);
    expect(await code()).toEqual([503,"internal"]);
    expect((await s.send(role,"PUT","/v1/me/call-settings",b,{receiveCalls:false,quietHours:null})).statusCode).toBe(200);
    expect(await code()).toEqual([409,"receiving_off"]);
    expect((await s.send(role,"PUT",`/v1/friendships/${friendshipId}/call-consent`,a,{friendshipId,enabled:false})).statusCode).toBe(200);
    expect(await code()).toEqual([409,"no_mutual_consent"]);
    expect(count).toBe(2);
    expect((await s.send(role,"POST",`/v1/calls/${callId}/token`,b)).statusCode).toBe(403);
  }finally{await s.finish();await suite.close()}
},30000)
