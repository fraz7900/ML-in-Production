import {begin,end,phoneApp,deferred,ears,REPORT,THANKS,press,action,live,React,jsonResponse,FRIEND} from "./remount";
import {safetyOutboxFor} from "../../projects/yaarian/apps/mobile/src/viewmodel/safetyOutbox";
import * as kit from "../../projects/yaarian/apps/mobile/src/ui/kit";
afterEach(end);
const ok=()=>new Response(null,{status:204});
const friends="GET /v1/friendships",profile="GET /v1/me/profile";
for(const os of ["ios","android"] as const)
for(const route of ["403","dual","nested","block"]){
 test(os+" "+route,async()=>{
 begin(os);
 const e=ears(),real=kit.Notice;
 let fills=0,frames=0;
 jest.spyOn(kit,"Notice").mockImplementation(function Observe(props){
   const prev=React.useRef(undefined);
   React.useLayoutEffect(()=>{
     if(props.live&&props.text===THANKS){frames++;if(prev.current===null)fills++}
     prev.current=props.text;
   });
   return React.createElement(real,props);
 });
 const said=()=>os==="ios"?e.times(THANKS):fills;
 const q=await phoneApp(),app=q.app,scope=q.owner.scopes.current()!,box=safetyOutboxFor(scope)!;
 const a=deferred<Response>(),status=deferred<Response>();
 const seen=[];let extra;
 box.onSent((r,u)=>seen.push([r.kind,u]));
 try{
   await q.chat();
   if(route==="block"){
     const b=deferred<Response>();q.answers.set("POST /v1/blocks",()=>b.promise);
     box.keep({kind:"block",accountId:FRIEND},"quiet_owl");
     await press(app,"Try again");
     scope.bus.publish({v:1,eventId:"evt_"+"b".repeat(22),type:"block.applied",accountId:FRIEND} as never);
     await app.pass();
     const reads=()=>q.sent.filter(x=>x===friends).length, before=reads();q.data(friends,{items:[]});
     b.resolve(jsonResponse({error:"internal"},500));await app.pass(1000);
     expect(seen).toEqual([["block",false],["block",true]]);expect(reads()-before).toBe(2);
     expect(action(app,"Report message")).toBeUndefined();expect(box.getSnapshot()).toHaveLength(0);return;
   }
   q.answers.set(REPORT,()=>a.promise);
   await press(app,"Report message");await press(app,"Harassment");await press(app,"Send report");await press(app,"Back");
   if(route==="403"){
     const was=q.answers.get(friends)!;
     q.answers.set("GET /v1/account/status",()=>status.promise);
     q.answers.set(friends,()=>jsonResponse({error:"suspended"},403));
     await scope.api.listFriends().catch(()=>{});await app.pass();
     expect(q.owner.auth.getView().barred).not.toBeNull();
     q.answers.set(friends,was);
     q.answers.set(profile,()=>jsonResponse({error:"internal"},500));
     status.resolve(jsonResponse({status:"active"}));await app.pass();
     expect(q.owner.auth.getView().barred).toBeNull();
     expect(q.owner.scopes.current()).toBe(scope);expect(box.hasOpenForm()).toBe(false);
     expect(action(app,"Try again")).toBeDefined();
   }
   if(route==="dual"){extra=q.rebuild();await extra.pass()}
   a.resolve(ok());await app.pass();
   expect(seen).toEqual([["report",true]]);
   if(route==="403"){
     await press(app,"Try again");await app.pass(120000);
     const before={visible:live(app).includes(THANKS),said:said()};
     console.log(os,route,before,app.text(),box.getWaitingThanks?.());
     await press(app,"Sign out on this phone");await press(app,"Sign out for good");await app.pass();
     expect(scope).not.toBe(q.owner.scopes.current());
     expect(before).toEqual({visible:true,said:1});return;
   }
   if(route==="dual"){
     await extra.pass();expect(said()).toBe(1);
     const original=live(app).includes(THANKS);expect(live(extra).includes(THANKS)).toBe(!original);
     const before=frames;const next=q.rebuild();await next.pass();
     expect(frames).toBe(before);expect(live(next)).not.toContain(THANKS);next.unmount();return;
   }
   const token={}, changes=[];
   box.subscribe(()=>changes.push([box.hasOpenForm(),box.getWaitingThanks?.()??null]));
   box.setFormOpen(token,true);await app.pass();
   console.log(os,route,changes);
   expect(live(app)).not.toContain(THANKS);expect(changes.length).toBeLessThan(4);
   box.setFormOpen(token,false);await app.pass();expect(said()).toBe(1);expect(live(app)).not.toContain(THANKS);
 }finally{extra?.unmount();app.unmount()}
 });
}
