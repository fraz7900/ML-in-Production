import {begin,end,phoneApp,deferred,ears,REPORT,THANKS,press,action,live,React,jsonResponse,CARD,ME} from "./remount";
import {safetyOutboxFor} from "../../projects/yaarian/apps/mobile/src/viewmodel/safetyOutbox";
import * as kit from "../../projects/yaarian/apps/mobile/src/ui/kit";
import {STORAGE_SAVING_TEXT as saving,STORAGE_SAVE_TEXT as failed} from "../../projects/yaarian/apps/mobile/src/viewmodel/accountTexts";
import {CoveredContext} from "../../projects/yaarian/apps/mobile/src/ui/Underneath";
afterEach(end);
const profile="GET /v1/me/profile", status="GET /v1/account/status";
for(const os of ["ios","android"] as const)
for(const route of ["barOnRead","barThenActive","barTogether","ask","setupDelete","update","form","suspended","storage"]){
 test(os+" "+route,async()=>{
 begin(os);
 const e=ears(),real=kit.Notice;
 let fills=0,filledAtMount=0,hiddenFills=0,storageMounts=0;
 const times=[];
 jest.spyOn(kit,"Notice").mockImplementation(function Observe(props){
   const prev=React.useRef(undefined),covered=React.useContext(CoveredContext);
   React.useLayoutEffect(()=>{
     if(props.live&&props.text===THANKS){
       if(prev.current===undefined)filledAtMount++;
       if(prev.current===null){fills++;times.push(["fill",performance.now()]);if(covered())hiddenFills++}
     }
     if(props.text===saving||props.text===failed){if(prev.current===undefined)storageMounts++;expect(!!props.live).toBe(false)}
     prev.current=props.text;
   });
   React.useLayoutEffect(()=>()=>{if(prev.current===THANKS)times.push(["gone",performance.now()])},[]);
   return React.createElement(real,props);
 });
 const q=await phoneApp(),scope=q.owner.scopes.current()!,box=safetyOutboxFor(scope)!;
 let app=q.app;
 const a=deferred<Response>(),p=deferred<Response>(),orig=q.answers.get(profile)!;
 const success=async()=>{a.resolve(new Response(null,{status:204}));await app.pass()};
 const state=()=>({visible:live(app).filter(x=>x===THANKS).length,ios:e.times(THANKS),fills,filledAtMount,hiddenFills});
 const check=(n:number,visible=n)=>expect(state()).toEqual({visible,ios:os==="ios"?n:0,fills:n,filledAtMount:0,hiddenFills:0});
 const restart=async()=>{app.unmount();app=q.rebuild();await app.pass()};
 try{
  await q.chat();q.answers.set(REPORT,()=>a.promise);
  for(const key of ["Report message","Harassment","Send report","Back"])await press(app,key);
  if(route.startsWith("bar")){
    if(route!=="barTogether"){
      await press(app,"Report message",1);await success();check(0);
      expect(box.getWaitingThanks()?.said).toBe(false);
    }
    let gets=0;
    const s=deferred<Response>(),denied=()=>jsonResponse({error:"suspended"},403);
    q.answers.set(profile,()=>++gets===1?(route==="barTogether"?p.promise:denied()):orig());
    if(route==="barThenActive")q.answers.set(status,()=>s.promise);
    else q.data(status,{status:"suspended",until:null,reason:"spam"});
    await restart();
    if(route==="barTogether"){
      a.resolve(new Response(null,{status:204}));p.resolve(denied());await app.pass();
    }
    expect(q.sent).toContain("GET /v1/account/status");
    console.log(os,route,"restart",state(),times,box.getWaitingThanks(),app.text());
    if(route!=="barThenActive"){
      expect(action(app,"Check again")).toBeDefined();
      expect(live(app)).not.toContain(THANKS);
      q.data(status,{status:"active"});await press(app,"Check again");
    }else {expect(action(app,"Check again")).toBeDefined();s.resolve(jsonResponse({status:"active"}));await app.pass()}
    expect(action(app,"Find friends")).toBeDefined();expect(q.owner.scopes.current()).toBe(scope);
    console.log(os,route,"active",state(),times,box.getWaitingThanks(),app.text());
    check(1);return;
  }
  if(route==="suspended"||route==="form"){
    await press(app,"Report message",1);await success();check(0);
    if(route==="suspended"){
      await q.suspend();expect(action(app,"Check again")).toBeDefined();check(0);
      await q.lift();
    }else await press(app,"Back");
    check(1);if(route==="form"){await press(app,"Report message");check(1,0);await press(app,"Back");check(1,0)}
    return;
  }
  q.answers.set(profile,()=>p.promise);
  if(route==="setupDelete")q.answers.set(profile,()=>jsonResponse({error:"not_found"},404));
  await restart();
  if(route==="storage"){
    const set=(notice,saveStatus)=>q.owner.auth.update({notice,saveStatus});
    set(saving,"pending");await app.pass();expect(app.text()).toContain(saving);
    await success();const early=state();
    p.resolve(jsonResponse({error:"not_found"},404));await app.pass();expect(app.text()).toContain(saving);
    set(failed,"failed");await app.pass();expect(app.text()).toContain(failed);expect(app.text()).not.toContain(saving);
    q.data("PUT /v1/me/profile",{...CARD,accountId:ME,handle:"me_here",interests:[]});
    await press(app,"English");await press(app,"Save profile");expect(app.text()).toContain(failed);check(1);
    const tile=app.find("friend",({type,props,words})=>typeof type==="string"&&!!props.onClick&&words.includes(CARD.handle));
    tile.props.onClick!({nativeEvent:{},stopPropagation(){},preventDefault(){},persist(){}});await app.pass(650);
    expect(action(app,"Report message")).toBeDefined();expect(app.text()).toContain(failed);check(1,0);
    await press(app,"Back");expect(app.text()).toContain(failed);check(1,0);
    set(null,"saved");await app.pass();expect(app.text()).not.toContain(failed);
    console.log(os,route,early,storageMounts,e.all());expect(e.all()).not.toContain(failed);expect(e.all()).not.toContain(saving);return;
  }
  if(route==="update"){q.owner.update.refused();await app.pass();expect(action(app,"Not now")).toBeDefined()}
  else {await press(app,"Sign out on this phone");if(route==="setupDelete")await press(app,"Delete it instead")}
  await success();check(0);expect(live(app,true)).not.toContain(THANKS);expect(box.getWaitingThanks()?.said).toBe(false);
  if(route!=="setupDelete"){p.resolve(orig());await app.pass();check(0);expect(action(app,"Friends")).toBeUndefined()}
  await press(app,route==="ask"?"Stay signed in":route==="update"?"Not now":"Keep my account");
  await app.pass(30000);check(1);
  if(route!=="setupDelete"){await press(app,"Find friends");check(1,0)}
 }finally{app.unmount()}
 });
}
