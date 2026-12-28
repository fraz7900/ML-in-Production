import assert from "node:assert/strict"
import {buildApp} from "../../projects/yaarian/services/backend/src/app.ts"
import {callPeople} from "../../projects/yaarian/services/backend/src/test-call-ends.ts"
import {isolatedDatabase} from "../../projects/yaarian/services/backend/src/test-db.ts"
import {idleMedia} from "../../projects/yaarian/services/backend/src/pair-lock-harness.ts"
import {shown,lineBlocked,transact} from "../../projects/yaarian/services/backend/src/db.ts"
import {accountUsage} from "../../projects/yaarian/services/backend/src/auth/replace.ts"
import {eraseRequestStep,requestEraseWorkSql} from "../../projects/yaarian/services/backend/src/safety/erase/request-step.ts"
import {requestKnownSql} from "../../projects/yaarian/services/backend/src/safety/erase/ended.ts"
const suite=await isolatedDatabase(),{pool}=suite,app=buildApp({...suite,media:idleMedia})
const {send,person,askFriend}=callPeople(app,pool), q=(sql,args=[])=>pool.query(sql,args), step=()=>eraseRequestStep(pool)
try {
const a=await person(),b=await person(),c=await person(),miss=await askFriend(a,c),r=await askFriend(a,b)
await q('DELETE FROM friend_requests WHERE id=$1',[miss.id])
await q("UPDATE erase_line SET line=now()-interval '50h'")
await q("UPDATE friend_requests SET expires_at=(SELECT line FROM erase_line)")
const observe=async()=>console.log((await q("SELECT "+requestKnownSql("r")+" AS known, "+requestEraseWorkSql+" AS due FROM friend_requests r")).rows, (await send("GET","/v1/friend-requests",b)).json().items.length)
await observe();assert.equal(await step(),'nothing_due')
await q("UPDATE erase_line SET line=line+interval '1 microsecond'")
await observe()
const compare=async (who,action)=>{
const answer=async id=>{const {statusCode,headers,body}=await send('POST','/v1/friend-requests/'+id+'/actions',who,{action,requestId:id});const {date,...h}=headers;return [statusCode,h,body]}
const x=await answer(r.id);assert.deepEqual(x,await answer(miss.id));return x[0]
}
for(const who of [a,b,c,undefined]) console.log('actions',await Promise.all(['accept','cancel','decline','bad'].map(x=>compare(who,x))))
await q("UPDATE accounts SET status='suspended' WHERE id=$1",[b.accountId])
console.log("suspended",await compare(b,"accept"))
await q("UPDATE accounts SET status='active' WHERE id=$1",[b.accountId])
await transact(pool,async db=>{await db.query("DELETE FROM erase_line");console.log("missing line", (await db.query("SELECT "+requestKnownSql("r")+" AS known,"+requestEraseWorkSql+" AS due FROM friend_requests r")).rows);throw Error('rollback')}).catch(e=>assert.equal(e.message,"rollback"))
await q("UPDATE erase_line SET line=now()-interval '48h'")
const other=await askFriend(b,c)
await q("UPDATE friend_requests SET expires_at=now()-interval '49h' WHERE id=$1",[other.id])
const usage=()=>Promise.all([a,b,c].map(x=>accountUsage(pool,x.accountId)))
for(const lock of ['SELECT id FROM accounts WHERE id=$1 FOR UPDATE','SELECT id FROM friend_requests WHERE sender=$1 FOR UPDATE']){
 await transact(pool,async db=>{assert.equal((await db.query(lock,[a.accountId])).rowCount,1);for(let i=0;i<4;i++)assert.equal(await step(),'try_again');assert.equal((await q('select * from friend_requests')).rowCount,2);console.log('blocked four times',lock)})
}
const u=await usage()
for (let i=0;i<2;i++){assert.equal(await step(),'erased');assert.deepEqual(await usage(),u)}
console.log('usage stable',u)
assert.equal((await send("PUT","/v1/me/profile",b,{interests:["music"],languages:["en"]})).statusCode,200)
const r2=await askFriend(a,b)
await q("UPDATE friend_requests SET created_at=now()-interval '14 days'+interval '30 minutes', expires_at=now()+interval '30 minutes'")
await q("UPDATE erase_line SET line=now()+interval '1 hour'")
await q("DELETE FROM sessions WHERE account_id=$1",[b.accountId])
await q("UPDATE accounts SET line_id=gen_random_uuid() WHERE id=$1",[a.accountId])
await q("UPDATE accounts SET status='closed',closed_at=now(), install_hash=NULL,line_id=(SELECT line_id FROM accounts WHERE id=$1) WHERE id=$2",[a.accountId,c.accountId])
await q("INSERT INTO blocks (blocker,target) VALUES ($1,$2)",[b.accountId,c.accountId])
for(const state of ['pending','expired']){
 await q("UPDATE friend_requests SET status=$1",[state])
 console.log("profile",state,(await send("GET","/v1/profiles/"+b.accountId,a)).statusCode)
 console.log('line +1h, old request expiry +30m',state,(await send("GET","/v1/friend-requests",a)).json().items.length,(await send('POST','/v1/friend-requests/'+r2.id+'/actions',a,{action:'cancel',requestId:r2.id})).statusCode,'shown',await shown(pool,a.accountId,b.accountId),'lineBlocked',await lineBlocked(pool,a.accountId,b.accountId),await step())
}
}finally{await app.close();await suite.close()}
