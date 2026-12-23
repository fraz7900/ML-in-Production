import { it, expect, vi } from 'vitest'
import { createOccupancy } from '../../projects/yaarian/services/backend/src/rooms/occupancy.ts'
const fake=vi.hoisted(()=>({locked:()=>{},ended:false,sid:"r"}))
vi.mock('../../projects/yaarian/services/backend/src/calls/routes.ts',()=>({
  lockCall:async()=>{fake.locked();return {call:{}, now:new Date(0)}},
  finishCall:async()=>{fake.ended=true}, callDeadline:()=>Infinity
}))
vi.mock('../../projects/yaarian/services/backend/src/db.ts',()=>({
  one:async()=>({state:'accepted',room_sid:fake.sid})
}))
vi.mock('../../projects/yaarian/services/backend/src/delivery.ts',()=>({
  change:async(_,operation)=>operation({query:async()=>{}},()=>{})
}))
vi.mock('../../projects/yaarian/services/backend/src/rooms/sweep.ts',()=>({limiter:()=>async fn=>fn()}))
const identities=(mask:number)=>['a','b'].filter((_,i)=>mask&(1<<i))
it('decision with accurate lists, including swaps, failed look, restart, changed SID and lock waits',async()=>{
 let checked=0,ends=0,both=0
 for(const variant of ["plain","error","restart","repair","late","lock delay"]) {
  for(const old of [0,1,2]) for(let bits=0;bits<256;bits++){
    const next=[0,2,4,6].map(i=>(bits>>i)&3)
    let occ=createOccupancy(),now=0,hooks=false,current=3
    fake.ended=false;fake.sid="r"
    function move(m:number){
      for(const id of identities(m & ~current)) occ.arrived("c",id)
      current=m
    }
    fake.locked=()=>{move(next[3]); if(variant==="repair")fake.sid="r2";if(variant==="late")now+=3001;if(variant==="lock delay")now+=1900}
    const svc={
     pool:{query:async()=>({rows:[{id:"c",room_sid:"r"}]})},
     media:{rooms:async()=>[{name:"c"}], participants:async()=>{
      if(variant==="error"&&now===30000) throw Error("unknown")
      const list=identities(current).map(identity=>({identity,sid:identity}))
      if(hooks)move(next[1])
      return list
     }}}
    const at=(ms:number)=>{now=ms;return occ.pass(svc,()=>now)}
    await at(0)
    move(old)
    for(const t of [3000,12000,21000,27000,30000]) {
      if(t===30000&&variant==="error") await at(t).catch(e=>{if(e.message!=="unknown")throw e})
      else await at(t)
    }
    if(variant==="restart")occ=createOccupancy()
    move(next[0])
    hooks=true
    // after record, before lock acquisition
    const lock=fake.locked
    fake.locked=()=>{move(next[2]);lock()}
    await at(33000)
    checked++
    if(next[3]===3)both++
    if(fake.ended){
      ends++
      if(next[0]===3 || next[3]===3 || ['restart','repair','late'].includes(variant))
        throw Error(JSON.stringify({variant,old,next}))
    }
  }
 }
 console.log({checked,both,ends})
 expect(ends).toBeGreaterThan(0)
},15000)
