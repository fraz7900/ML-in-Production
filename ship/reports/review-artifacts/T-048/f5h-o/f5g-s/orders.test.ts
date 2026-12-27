import {begin, end, press, field, deferred, action, REPORT, FIRST, FRIEND, ME, jsonResponse} from "./saved/remount";
import {boxOf, start, ok, broken, seenNow} from "./hand";
import {makeCall} from "../../projects/yaarian/apps/mobile/test-support/fixtures";
afterEach(end);
for (const os of ["ios","android"] as const) for (const mode of ["bar","bar-timeout","bar-after","other","same","reason","box","ring","question","block","plain"]) for (const words of ["","note"]) {
 if(mode==="block"&&words)continue; // explicitly excluded in the brief
 test(os+" "+mode+" "+(words||"empty"), async()=>{
   begin(os);
   const {q,ears}=await start(os);
   const app=q.app, box=boxOf(q);
   try {
     const a=deferred<Response>(), b=deferred<Response>();
     q.answers.set(REPORT,()=>a.promise);
     await press(app,"Report message");
     await press(app,"Harassment");
     if(words){field(app).onChangeText!(words);await app.pass()}
     await press(app,"Send report");
     if(mode==="box")await press(app,"Back");
     await app.pass(31000);
     q.answers.set(REPORT,()=>b.promise);
     await press(app,mode==="box"?"Try again":"Send report");
     expect(q.sent.filter(k=>k===REPORT)).toHaveLength(2);
     const now=Date.now();
     const call=makeCall({caller:FRIEND as never,callee:ME,createdAt:new Date(now).toISOString(),ringExpiresAt:new Date(now+60000).toISOString()});
     const event={v:1,eventId:"evt_HHHHHHHHHHHHHHHHHHHHHH"};
     const suspend=async()=>{
       q.data("GET /v1/account/status",{status:"suspended",until:null,reason:"spam"});
       const key="GET /v1/friendships", old=q.answers.get(key)!;
       q.answers.set(key,()=>jsonResponse({error:"suspended"},403));
       await q.owner.scopes.current()!.api.listFriends().catch(()=>undefined);
       await app.pass();
       q.answers.set(key,old);
       expect(action(app,"Check again")).toBeDefined();
     };
     if(mode==="bar"||mode==="bar-timeout")await suspend();
     if(mode==="other"||mode==="same"){
       await press(app,"Back");
       await press(app,"Report message",mode==="other"?1:0);
     }
     if(mode==="reason")await press(app,"Other");
     if(mode==="block")await press(app,"Block");
     if(mode==="ring"){
       q.owner.scopes.current()!.bus.publish({...event,type:"call.ringing",call} as never);
       await app.pass();
       expect(action(app,"Decline")).toBeDefined();
     }
     if(mode==="question"){
       for(const label of ["Back","Back","Settings","Sign out on this phone"])await press(app,label);
       expect(action(app,"Stay signed in")).toBeDefined();
     }
     a.resolve(ok()); await app.pass();
     const first=[ears.said(),seenNow(app),box.getWaitingThanks(),box.getReportOnWay()];
     if(mode==="bar-after")await suspend();
     if(mode.startsWith("bar")){
       q.data("GET /v1/account/status",{status:"active"});
       await press(app,"Check again");
       expect(action(app,"Settings")).toBeDefined();
       expect(boxOf(q)).toBe(box);
       expect(box.getReportOnWay()).toBe(true);
     }
     if(mode==="bar-timeout")await app.pass(31000);
     else { b.resolve(broken()); await app.pass(); }
     expect(box.getReportOnWay()).toBe(false);
     expect(box.getSnapshot()).toHaveLength(0);
     if(mode==="ring"){
       q.owner.scopes.current()!.bus.publish({...event,type:"call.cancelled",callId:call.id} as never);
       await app.pass(1000);
       if(action(app,"Close"))await press(app,"Close");
     }
     if(mode==="question")await press(app,"Stay signed in");
     if(mode==="block")await press(app,"Go back");
     if(mode==="plain"||mode==="reason"){
       expect(field(app).value).toBe("");
       await press(app,"Block");
       expect(action(app,"Go back")).toBeDefined();
       expect(app.text()).not.toContain(FIRST);
       await press(app,"Go back");
     }
     if(!mode.startsWith("bar") && mode!=="box" && mode!=="question")await press(app,"Back");
     await app.pass(1500);
     console.log(os,mode,!!words,JSON.stringify({first,total:ears.said(),under:ears.underCover(),visible:seenNow(app),waiting:box.getWaitingThanks()}));
     expect(ears.said()).toBe(1);
   } finally { app.unmount() }
 });
}
