import {begin,end,React,press,field,FRIEND,OTHER,ME,CARD,REPORT,deferred,jsonResponse,phoneApp,mount,action} from "./saved/remount";
import {start,boxOf,ok,seenNow,watchThanks,sendAndBack,FRIENDS,cover} from "./hand";
import {SafetyOutbox} from "../../projects/yaarian/apps/mobile/src/viewmodel/safetyOutbox";
import {PracticeReport} from "../../projects/yaarian/apps/mobile/src/ui/PracticeReport";
import {sessionOf} from "../../projects/yaarian/apps/mobile/test-support/storageFakes";
afterEach(end);
const receipt=(id:string)=>({kind:"report",report:{targetAccountId:FRIEND,context:"chat",category:"harassment",messageId:id}} as const);
for(const takeOuter of [false,true])for(const takeInner of [false,true])for(const throws of [false,true]){
 test("nested "+JSON.stringify({takeOuter,takeInner,throws}),()=>{
   const out=new SafetyOutbox({} as never,{subscribe:()=>()=>{}});
   const a=receipt("a"), b=receipt("b"), c=receipt("c");
   const queued=jest.spyOn(out,"queueThanks");
   out.onSent(r=>{
     if(r===a){
       if(takeOuter)expect(out.claimThanks()).toBe(true);
       if(throws)expect(()=>out.sent(b,true)).toThrow("inner");
       else out.sent(b,true);
       expect(queued).toHaveBeenCalledTimes(Number(!throws&&!takeInner));
     }else if(r===b){
       if(takeInner)expect(out.claimThanks()).toBe(true);
       if(throws)throw new Error("inner");
     }
   });
   out.sent(a,true);
   const wanted=Number(!takeOuter)+Number(!throws&&!takeInner);
   expect(queued).toHaveBeenCalledTimes(wanted);
   expect(out.messageReported("a")&&out.messageReported("b")).toBe(true);
   out.sent(c,true);
   expect(queued).toHaveBeenCalledTimes(wanted+1);
 });
}
test("throw aborts dispatch, next receipt still works",()=>{
 const out=new SafetyOutbox({} as never,{subscribe:()=>()=>{}});
 const stop=out.onSent(()=>{out.claimThanks();throw new Error("interrupt")});
 expect(()=>out.sent(receipt("a"),true)).toThrow("interrupt");
 expect(out.getWaitingThanks()).toBeNull();
 stop();
 out.sent(receipt("b"),true);
 expect(out.getWaitingThanks()).toEqual({id:1,said:false});
});
for(const os of ["ios","android"] as const){
 for(const ending of ["signout","rejected"]){
 test(os+" waiting directly from suspension then "+ending+" and different account",async()=>{
   begin(os);
   const {q,ears}=await start(os);
   const {app,owner}=q;
   try{
     const old=boxOf(q);
     const post=await sendAndBack(q,app);
     await q.suspend();
     post.resolve(ok()); await app.pass();
     expect(old.getWaitingThanks()).toEqual({id:1,said:false});
     expect([ears.said(),seenNow(app)]).toEqual([0,false]);
     if(ending==="signout")await owner.auth.signOut();
     else await owner.auth.sessionRejected(owner.auth.token()!);
     await app.pass();
     expect(owner.scopes.current()).toBeNull();
     expect(old.getWaitingThanks()).toBeNull();
     q.data("GET /v1/account/status",{status:"active"});
     q.data("GET /v1/me/profile",{...CARD,accountId:OTHER,handle:"nice_owl"});
     q.answers.set("POST /v1/accounts",()=>jsonResponse({...sessionOf("B",OTHER),ageAssurance:"declared"},201));
     await owner.auth.register({handle:"nice_owl",declaredAdult:true,acceptedTerms:true}); await app.pass();
     expect(owner.auth.token()).toBe(sessionOf("B",OTHER).sessionToken);
     expect(action(app,"Settings")).toBeDefined();
     expect(boxOf(q)).not.toBe(old);
     old.sent(receipt("old"),true);await app.pass();
     expect([old.getWaitingThanks(),boxOf(q).getWaitingThanks(),ears.said(),seenNow(app)]).toEqual([null,null,0,false]);
   }finally{app.unmount()}
 });
 }
 test(os+" Block fallback only for unseen, no thanks",async()=>{
   begin(os); const ears=watchThanks(os); const q=await phoneApp();
   try{
    const count=()=>q.sent.filter(k=>k===FRIENDS).length;
    const n=count(), box=boxOf(q);
    const req={kind:"block",accountId:FRIEND} as const;
    box.sent(req,false);await q.app.pass();expect(count()).toBe(n);
    box.sent(req,true);await q.app.pass();expect(count()).toBe(n+1);
    expect([box.getWaitingThanks(),ears.said()]).toEqual([null,0]);
   }finally{q.app.unmount()}
 });
 for(const covered of [false,true])for(const words of ["","words"]){
 test(os+" practice failed line covered="+covered+" words="+words,async()=>{
   begin(os); const ears=watchThanks(os); const q=await phoneApp(); const outbox=boxOf(q);
   const post=deferred<Response>();q.answers.set(REPORT,()=>post.promise);
   let hidden=false;
   const card=mount(React.createElement(PracticeReport,{
     reporting:{api:q.owner.scopes.current()!.api,outbox,blockPeer:async()=>"ok",open:null,set:jest.fn()},
     reported:{requestId:"r1",accountId:FRIEND,name:"quiet_owl"},covered:()=>hidden
   }));
   try{
    await press(card,"Report");await press(card,"Harassment");
    if(words){field(card).onChangeText!(words);await card.pass()}
    await press(card,"Send report");await card.pass(31000);
    expect(card.text()).toContain("Can't reach Yaarian");
    hidden=covered;
    if(covered)expect(await cover(q,q.app)).toBe(true);
    post.resolve(ok());await card.pass();
    expect(ears.said()).toBe(covered?0:1);
    expect(outbox.getWaitingThanks()!==null).toBe(covered);
    if(covered){
      expect(outbox.getWaitingThanks()).toMatchObject({said:false});
      expect(seenNow(card)).toBe(false);
      hidden=false;
      await press(q.app,"Not now");
      expect(outbox.getWaitingThanks()).toMatchObject({said:true});
    }
    expect(ears.said()).toBe(1);
   }finally{card.unmount();q.app.unmount()}
 });
 }
}
