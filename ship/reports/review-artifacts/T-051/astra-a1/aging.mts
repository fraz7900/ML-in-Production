// From projects/yaarian use timeout 25 env NODE_ENV=test YAARIAN_TEST_DATABASE=yaarian_astra_a1_test node --import tsx ../../data/astra-a1/aging.mts
// Requires local PostgreSQL. Only the disposable review database and a fresh schema.
import {isolatedDatabase} from "../../projects/yaarian/services/backend/src/test-db.ts";
import {createInvitation,claimInvitation} from "../../projects/yaarian/services/backend/src/auth/invitations.ts";
import {transact} from "../../projects/yaarian/services/backend/src/db.ts";
import assert from "node:assert/strict";
assert.equal(process.env.YAARIAN_TEST_DATABASE,"yaarian_astra_a1_test");
const suite=await isolatedDatabase();
try{
 const made=await transact(suite.pool,async db=>{
   await db.query("SELECT pg_sleep(1.25)");
   return createInvitation(db,1);
 });
 const good=await transact(suite.pool,db=>claimInvitation(db,made));
 assert.equal(good,true,"newly issued one-second code should have some life left");
}finally{await suite.close()}
