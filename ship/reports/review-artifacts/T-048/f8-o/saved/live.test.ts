import {begin,end,React,phoneApp,press,REPORT,THANKS,deferred,live,jsonResponse} from "./o/phone";
import * as kit from "../../projects/yaarian/apps/mobile/src/ui/kit";
afterEach(()=>end());
test.each(["failed","ok"])("Android: late success then %s retry",async result=>{
 begin("android");
 const real=kit.Notice;
 let fills=0;
 jest.spyOn(kit,"Notice").mockImplementation(function Observed(props){
   const prev=React.useRef<string|null|undefined>(undefined);
   React.useLayoutEffect(()=>{
     if(props.live && props.text===THANKS && prev.current===null)fills++;
     prev.current=props.text;
   });
   return React.createElement(real,props);
 });
 const q=await phoneApp();
 try{
  await q.chat();const a=deferred<Response>(),b=deferred<Response>();q.answers.set(REPORT,()=>a.promise);
  await press(q.app,"Report message");await press(q.app,"Harassment");await press(q.app,"Send report");await press(q.app,"Back");await q.app.pass(31000);
  q.answers.set(REPORT,()=>b.promise);await press(q.app,"Try again");
  expect(q.sent.filter(k=>k===REPORT)).toHaveLength(2);
  a.resolve(new Response(null,{status:204}));await q.app.pass();
  expect(live(q.app)).toContain(THANKS);expect(fills).toBe(1);
  b.resolve(result==="ok"?new Response(null,{status:204}):jsonResponse({error:"internal"},500));await q.app.pass();
  expect(live(q.app)).toContain(THANKS);console.log("Android empty-to-full transitions",result,fills);
  expect(fills).toBe(result==="ok"?2:1);
 }finally{q.app.unmount()}
})
