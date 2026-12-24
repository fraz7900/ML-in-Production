import {createOccupancy} from "../../projects/yaarian/services/backend/src/rooms/occupancy.ts"
import {useBackend} from "./stubs.ts"

it("two rooms at once are unknown; listing or hook carries across the change, including returns during an answer", async()=>{
for(const listed of [true,false])for(const during of [true,false])for(const who of ["a","b"])for(const mode of ["return","together","duplicate","failure","changed"]){
 const o=createOccupancy(); let sid="old",t=0,ended=-1;
 useBackend({change: op=>op({query:async()=>{}},()=>{}),lockCall:async()=>({call:{id:"c"},now:new Date(0)}),
 current:async()=>({state:"accepted",room_sid:sid}),finishCall:async()=>{ended=t}})
 if(!listed)o.arrived("c","a");
 const s={pool:{query:async()=>({rows:[{id:"c",room_sid:sid}]})},media:{
 rooms:async()=>t===42&&mode==="duplicate"?[{name:"c"},{name:"c"}]:[{name:"c"}],
 participants:async()=>{
 if(t===0&&listed)return [{identity:"a"}];
 if(t===30&&during)o.arrived("c",who);
 if(t===42&&mode==="changed")sid="third";
 if(t===42&&mode==="failure")throw Error("down");
 if(t===42&&mode==="together")return [{identity:"a"},{identity:"b"}];
 return []
 }}}
 for(t=0;t<=78&&ended<0;t+=3){
 if(t===12)sid="next";
 if(t===30&&!during)o.arrived("c",who);
 try{await o.pass(s,()=>1000*t)}catch(e){expect(["down","occupancy_unknown"]).toContain(e.message)}
 }
 const expected=mode==="changed"||mode==="together"?75:who==="b"?(during?63:60):mode==="return"?42:45;
 expect({listed,during,who,mode,ended}).toEqual({listed,during,who,mode,ended:expected});
}
})
