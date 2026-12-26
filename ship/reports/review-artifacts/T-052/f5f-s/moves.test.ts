import {begin,end,phoneApp,deferred,ears,REPORT,THANKS,press,action,live,React,CARD} from "./remount";
import * as kit from "../../projects/yaarian/apps/mobile/src/ui/kit";
afterEach(end);
for(const os of ["android","ios"] as const)
for(const move of ["enter","leave","tab"]){
 test(os+" "+move,async()=>{
 begin(os);
 const e=ears(),real=kit.Notice;
 let app,watch=false,fills=0;
 const frames=[];
 jest.spyOn(kit,"Notice").mockImplementation(function Observe(props){
   const prev=React.useRef(undefined);
   React.useLayoutEffect(()=>{
     if(props.live&&props.text===THANKS){
       if(prev.current===null)fills++;
       if(watch && live(app).includes(THANKS)) frames.push(app.text());
     }
     prev.current=props.text;
   });
   return React.createElement(real,props);
 });
 const q=await phoneApp();app=q.app;
 const a=deferred<Response>();
 try{
   await q.chat();q.answers.set(REPORT,()=>a.promise);
   for(const key of ["Report message","Harassment","Send report","Back"])await press(app,key);
   if(move!=="leave")await press(app,"Back");
   a.resolve(new Response(null,{status:204}));await app.pass();
   expect(live(app)).toContain(THANKS);
   watch=true;
   if(move==="enter")await q.tile(CARD.handle);
   else await press(app,move==="leave"?"Back":"Find friends");
   expect(action(app,move==="leave"?"Friends":move==="enter"?"Report message":"Music")).toBeDefined();
   expect(live(app)).not.toContain(THANKS);expect(fills).toBe(1);expect(e.times(THANKS)).toBe(os==="ios"?1:0);
   const stale=frames.filter(text=>move==="leave"?text.includes("Find friends"):move==="enter"?!text.includes("Find friends"):text.includes("Music"));
   console.log(os,move,frames,stale);
   expect(stale).toHaveLength(0);
 }finally{app.unmount()}
 });
}
