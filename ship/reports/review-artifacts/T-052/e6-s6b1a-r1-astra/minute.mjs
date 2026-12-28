import {createMinute} from '../../projects/yaarian/services/backend/src/safety/erase/queue.ts'
import assert from 'node:assert/strict'
for (const latency of [5,50,250]){
 let t=0,ticks=0
 const rows=Array.from({length:5000},(_,id)=>({id:String(id),ended:'same'}))
 const remaining=Array.from({length:7},(_,kind)=>new Map(rows.map(item=>[item.id,[2,1,1,2,1,1,1][kind]])))
 const queues=remaining.map((left,k)=>({
  drain:k===0,
  list:async after=>{
   const i=after?Number(after.id)+1:0
   return rows.slice(i).concat(rows.slice(0,i)).filter(r=>left.has(r.id)&&(k<5||!remaining[4].has(r.id))).slice(0,500)
  },
  step:async id=>{
   t+=latency
   if((k===5&&[0,2,3].some(j=>remaining[j].has(id)))||(k===6&&[1,5].some(j=>remaining[j].has(id))))return 'idle'
   if(left.get(id)>1){left.set(id,left.get(id)-1);return 'more'}
   left.delete(id);return k===3?'idle':'did'
  }
 }))
 const run=createMinute(queues,{turnMs:10000/7,now:()=>t,stopped:()=>false,pause:async()=>{t+=20},failed:()=>assert.fail(),everyKind:true})
 while(remaining.some(m=>m.size)&&ticks<2880){await run(t+10000);ticks++}
 console.log('5000 synthetic deletions, ms/step',latency,'minutes',ticks,'remaining',remaining.map(m=>m.size))
}
let t=0
const seen=[]
const q={list:async()=>[{id:'1'},{id:'2'},{id:'3'}],step:async id=>{seen.push([id,t]);t+=1;return 'did'}}
await createMinute([q],{turnMs:10,now:()=>t,stopped:()=>false,pause:async()=>{t+=20},failed:()=>assert.fail(),everyKind:true})(10)
console.log('start times with deadline 10ms',seen)
