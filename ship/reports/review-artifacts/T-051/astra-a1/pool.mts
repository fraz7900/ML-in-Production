// From projects/yaarian run timeout 20 node --import tsx ../../data/astra-a1/pool.mts
import pg from "../../projects/yaarian/node_modules/pg/lib/index.js";
import {EventEmitter} from "node:events";
import assert from "node:assert/strict";
import {POOL_CHECKOUT_TIMEOUT_MS} from "../../projects/yaarian/services/backend/src/db.ts";
import {transactWithin} from "../../projects/yaarian/services/backend/src/budget.ts";
import {registrar} from "../../projects/yaarian/services/backend/src/auth/replace.ts";
class TestConnection extends EventEmitter {
  _queryable=true;
  connect(done:any){queueMicrotask(()=>done(null));}
  end(){this.emit("end");}
}
const pool=new pg.Pool({max:1,Client:TestConnection,connectionTimeoutMillis:POOL_CHECKOUT_TIMEOUT_MS} as any);
const held=await pool.connect();
try {
 await assert.rejects(transactWithin(pool,30,async()=>{}),{status:503});
 const start=Date.now();
 const reg=registrar({pool,config:{INVITATION_REQUIRED:true}} as any);
 try{
  await reg({installHash:"x",handle:"alpha",clientVersion:"1.0.0",termsVersion:"2026-12-16",closeAccount:undefined},new AbortController().signal);
  assert.fail("pool is full");
 }catch(e:any){
  console.log(Date.now()-start,e.message,e.status,e.statusCode);
  assert.equal(e.status,503,"expected an overload response");
 }
} finally { held.release(); await pool.end(); }
