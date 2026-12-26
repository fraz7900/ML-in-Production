import {isolatedDatabase} from '../../projects/yaarian/services/backend/src/test-db.ts'
import {lockAccountForStatus} from '../../projects/yaarian/services/backend/src/db.ts'
import {change,Delivery} from '../../projects/yaarian/services/backend/src/delivery.ts'
import {closeAccount,endForBarred} from '../../projects/yaarian/services/backend/src/auth/close-account.ts'
import {HttpError} from '../../projects/yaarian/services/backend/src/http.ts'
import assert from 'node:assert/strict'
assert.equal(process.env.YAARIAN_TEST_DATABASE,'yaarian_astra_a8_test')
const suite=await isolatedDatabase()
const {pool}=suite
try {
 const services={pool,config:suite.config,delivery:new Delivery(undefined)}
 const failures=[]
 for(const barred of [false,true]) for(const budget of [undefined,5000]) for(const sync of [false,true]){
   const id='acct_'+[barred,budget,sync].join('_')
   const status=barred?'suspended':'active'
   await pool.query("INSERT INTO accounts(id,handle,terms_version,declared_adult,status) VALUES($1,$1,now(),true,$2)",[id,status])
   await pool.query("INSERT INTO sessions VALUES(md5($1),$1,now()+interval '1 day')",[id])
   function failure():never {throw new HttpError(409,'conflict',true)}
   const between:()=>Promise<void>=sync?failure:async()=>failure()
   await assert.rejects(change(pool,async(db,deliver)=>{
     const key=await lockAccountForStatus(db,id)
     assert.ok(key)
     const tx={db,deliver,services}
     if(barred) await endForBarred(tx,key,{heldCall:'skip',between})
     else await closeAccount(tx,key,{onlyIf:'not-closed',heldCall:'skip',between,mark:'none',erase:'nothing'})
   },budget),{status:409,code:'conflict'})
   const result=(await pool.query("SELECT status,(SELECT count(*)::int FROM sessions WHERE account_id=$1) AS sessions FROM accounts WHERE id=$1",[id])).rows[0]
   console.log({barred,budget,sync,...result})
   if(result.status!==status||result.sessions!==1) failures.push({barred,budget,sync})
 }
 assert.deepEqual(failures,[])
}finally{await suite.close()}
