import {createOccupancy} from "../../projects/yaarian/services/backend/src/rooms/occupancy.ts"
import {useBackend} from "./stubs.ts"
it("same room made just after first read, two brief visitors, then both return during distinct empty answers",async()=>{
 const o=createOccupancy(); let t=0,ended=-1;
 useBackend({change: op=>op({query:async()=>{}},()=>{}),lockCall:async()=>({call:{id:"c"},now:new Date(0)}),
 current:async()=>({state:"accepted",room_sid:"s"}),finishCall:async()=>{ended=t}})
 const s={pool:{query:async()=>({rows:[{id:"c",room_sid:t?"s":null}]})},media:{
 rooms:async()=>t?[{name:"c"}]:[],
 participants:async()=>{
 if(t===3)o.arrived("c","a");
 if(t===6)o.arrived("c","b");
 return []
 }}}
 await o.pass(s,()=>0);
 // At 0.3 and 0.8s in the now-ready room, each visits and leaves separately.
 o.arrived("c","a");o.arrived("c","b");
 for(t=3;t<=75&&ended<0;t+=3)await o.pass(s,()=>1000*t);
 expect(ended-0.8).toBeLessThanOrEqual(36.5)
})
