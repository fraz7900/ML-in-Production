import {begin,end,phoneApp,deferred,ears,REPORT,THANKS,press,action,live,React,jsonResponse,FRIEND,OTHER,CARD} from "./remount";
import {safetyOutboxFor} from "../../projects/yaarian/apps/mobile/src/viewmodel/safetyOutbox";
import * as kit from "../../projects/yaarian/apps/mobile/src/ui/kit";
import {sessionOf} from "../../projects/yaarian/apps/mobile/test-support/storageFakes";
afterEach(end);
const ok=()=>new Response(null,{status:204});
const profile="GET /v1/me/profile", friends="GET /v1/friendships";
for(const os of ["ios","android"] as const)
for(const mode of ["failed","held","cover","overlap","replace","close","navigate","form","gap","late403","sameTick"]){
 test(os+" "+mode,async()=>{
 begin(os);
 const e=ears(), real=kit.Notice;
 let fills=0, frames=0;
 jest.spyOn(kit,"Notice").mockImplementation(function Observe(props){
   const prev=React.useRef(undefined);
   React.useLayoutEffect(()=>{
     if(props.live && props.text===THANKS){frames++;if(prev.current===null)fills++}
     prev.current=props.text;
   });
   return React.createElement(real,props);
 });
 const said=()=>os==="ios"?e.times(THANKS):fills;
 const q=await phoneApp(),scope=q.owner.scopes.current()!,box=safetyOutboxFor(scope)!;
 const a=deferred<Response>(),b=deferred<Response>(),p=deferred<Response>();
 let app=q.app,extra;
 const seen=[],snap=()=>box.getWaitingThanks?.(),show=()=>live(app).includes(THANKS);
 box.onSent((r,u)=>{if(r.kind==="report")seen.push(u)});
 let calls=0; box.subscribe(()=>{calls++});
 try{
   await q.chat();q.answers.set(REPORT,()=>a.promise);
   await press(app,"Report message");await press(app,"Harassment");await press(app,"Send report");await press(app,"Back");
   if(["failed","held","late403"].includes(mode)){
     const original=q.answers.get(profile)!;
     q.answers.set(profile,()=>p.promise);
     if(mode==="late403"){await q.suspend();await q.lift()}
     else {app.unmount();app=q.rebuild();await app.pass()}
     expect(app.text()).toContain("Loading");
     expect(q.owner.scopes.current()).toBe(scope);
     if(mode!=="held")p.resolve(jsonResponse({error:"internal"},500));
     await app.pass();
     a.resolve(ok());await app.pass(120000);
     expect(seen).toEqual([true]);
     const before={said:said(),visible:show()};
     console.log(os,mode,before,snap(),app.text());
     if(mode==="held")p.resolve(original());
     else {q.answers.set(profile,original);await press(app,"Try again")}
     await app.pass();
     console.log(os,mode,"resolved",said(),show(),snap());
     expect(said()).toBe(1);
     expect(before).toEqual({said:1,visible:true});return;
   }
   if(mode==="gap"){
     app.unmount();a.resolve(ok());await app.pass();app=q.rebuild();await app.pass();
     console.log(os,mode,seen,said(),show(),snap());return;
   }
   if(mode==="close"){
     await q.owner.auth.signOut();await app.pass();
     q.answers.set("POST /v1/accounts",()=>jsonResponse({...sessionOf("B",OTHER),ageAssurance:"declared"},201));
     q.data(profile,{...CARD,accountId:OTHER,handle:"nice_owl"});
     await q.owner.auth.register({handle:"nice_owl",declaredAdult:true,acceptedTerms:true});await app.pass();
     expect(q.owner.scopes.current()).not.toBe(scope);expect(action(app,"Find friends")).toBeDefined();
     a.resolve(ok());await app.pass();expect(frames).toBe(0);expect(said()).toBe(0);expect(seen).toEqual([]);return;
   }
   if(mode==="cover"){
     const orig=q.answers.get(friends)!;q.answers.set(friends,()=>jsonResponse({error:"client_too_old"},403));
     await scope.api.listFriends().catch(()=>{});await app.pass();q.answers.set(friends,orig);
     expect(action(app,"Not now")).toBeDefined();
   }
   if(mode==="replace"||mode==="sameTick"){
     await app.pass(31000);q.answers.set(REPORT,()=>b.promise);await press(app,"Try again");
     expect(q.sent.filter(x=>x===REPORT)).toHaveLength(2);
   }
   if(["form","overlap","replace"].includes(mode))await press(app,"Report message",1);
   if(mode==="overlap"){extra=q.rebuild();await extra.pass();expect(box.hasOpenForm()).toBe(true)}
   a.resolve(ok());if(mode==="sameTick")b.resolve(ok());await app.pass();
   if(mode==="sameTick"){console.log(os,mode,seen,said(),show(),snap());return}
   if(mode!=="navigate"){expect(said()).toBe(0);expect(frames).toBe(0)}
   if(mode==="cover")await press(app,"Not now");
   if(mode==="replace"){b.resolve(ok());await app.pass();expect(seen).toEqual([true,true]);expect(said()).toBe(0)}
   if(mode==="overlap"){app.unmount();app=extra;extra=undefined;await app.pass()}
   if(mode==="form"||mode==="replace")await press(app,"Back");
   console.log(os,mode,seen,said(),show(),calls,snap());
   expect(said()).toBe(1);expect(show()).toBe(true);
   if(mode==="form"){
     await press(app,"Report message",1);await press(app,"Back");expect(show()).toBe(false)
   }
   if(mode!=="overlap")await press(app,"Back");
   await press(app,"Find friends");await press(app,"Friends");
   expect(show()).toBe(false);expect(said()).toBe(1);expect(calls).toBeLessThan(100);
 }finally{app.unmount();extra?.unmount()}
 });
}
