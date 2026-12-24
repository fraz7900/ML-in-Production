import {expect,it,vi,afterEach} from 'vitest';
import {EXISTING_ACCOUNT_HEADER} from '@yaarian/shared';
import {againOn503,callPeople} from '../../projects/yaarian/services/backend/src/test-call-ends.ts';
import {createOccupancy} from '../../projects/yaarian/services/backend/src/rooms/occupancy.ts';
afterEach(()=>vi.restoreAllMocks());
for(const [ms,status,max] of [[3999,503,1],[4000,503,1],[4001,503,4],[5000,503,4],[5000,500,1]])it('retry '+ms+' '+status,async()=>{
 let now=0,n=0;
 vi.spyOn(performance,'now').mockImplementation(()=>now);
 await againOn503(async()=>{n++;now+=ms;return {statusCode:status}});
 expect(n).toBe(max)
});
it('a slow confirmation challenge followed by an immediate 503 should fail',async()=>{
 let now=0,n=0;
 vi.spyOn(performance,'now').mockImplementation(()=>now);
 const app={inject:async o=>{
   n++;
   if(!o.headers){if(n===1)now+=4200;return {statusCode:409,headers:{[EXISTING_ACCOUNT_HEADER.toLowerCase()]:'confirm'}}}
   return {statusCode:n===2?503:201,headers:{}}
 }};
 const close=await callPeople(app,{query:async()=>{}}).closing({accountId:'test'});
 expect((await againOn503(close)).statusCode).toBe(503)
});
for(const gap of [9999,10000,10001,15000])for(const visible of [true,false])it('new room return after '+gap+' ms, visible next time '+visible,async()=>{
 const loop=createOccupancy();let now=0,sid='old',answer=['a','b'],during=false,due=[];
 const svc={pool:{query:async()=>({rows:[{id:'x',room_sid:sid}]}),connect:async()=>{due.push(now);throw Error('due')}},
 media:{rooms:async()=>[{name:'x'}],participants:async()=>{if(during)loop.arrived('x','b');return answer.map(identity=>({identity}))}}};
 async function look(t){now=t;await loop.pass(svc,()=>now).catch(e=>{if(e.message!=='due')throw e})}
 await look(0);sid='new';answer=['a'];await look(3000);await look(6000);
 during=true;await look(6000+gap);during=false;
 if(visible)answer=['a','b'];
 for(let i=1;i<=22;i++)await look(6000+gap+i*3000);
 if(visible)expect(due).toEqual([]);
 else expect(due[0]).toBe(6000+gap+(gap>10000?11:6)*3000)
})
