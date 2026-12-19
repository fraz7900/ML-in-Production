import {it,expect,vi} from 'vitest';
import {isolatedDatabase} from './test-db.js';
import {change} from './delivery.js';
it("R2 unregistered delivery does not vanish silently",async()=>{
 const db=await isolatedDatabase(), job=vi.fn();
 try{
  const result=await change(db.pool,async(_client,deliver)=>{deliver(["test"],job);return "ok"});
  await new Promise(r=>setImmediate(r));
  expect([result,job.mock.calls.length]).toEqual(["ok",1]);
 }finally{await db.close()}
});
