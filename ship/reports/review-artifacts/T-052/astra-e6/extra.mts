import './check.mts'
import {randomUUID} from 'node:crypto'
import {isolatedDatabase} from '../../projects/yaarian/services/backend/src/test-db.ts'
import {buildApp} from '../../projects/yaarian/services/backend/src/app.ts'
import {lineBlocked} from '../../projects/yaarian/services/backend/src/db.ts'
import {preserveReport} from '../../projects/yaarian/services/backend/src/safety/routes.ts'
import assert from 'node:assert/strict'
const db=await isolatedDatabase()
const app=buildApp({...db})
const q=(s,...p)=>db.pool.query(s,p)
const send=(u,method,url,payload?)=>app.inject({method,url:'/v1/'+url,headers:u?{authorization:'Bearer '+u.sessionToken}:{},payload})
const reg=(installId,handle)=>send(null,'POST','accounts',{installId,handle,clientVersion:'1.0.0',acceptedTermsVersion:'2026-12-16',declaredAdult:true})
try {
const phone=randomUUID()
const l=(await reg(phone,'linden')).json(), d=(await reg(randomUUID(),'birch')).json()
const r=await send(l,'POST','friend-requests',{to:d.accountId,introPromptId:'new_here'})
assert.equal(r.statusCode,201)
assert.equal((await send(d,'DELETE','account')).statusCode,200)
await q("update account_erasures set asked_at=now()-interval '29 days',due_at=now()+interval '1 day'")
await q("update friend_requests set created_at=now()-interval '30 days'")
const before=await reg(phone,'larch')
assert(before.headers['existing-account'])
await q("delete from friend_requests where recipient=$1",d.accountId)
const after=await reg(phone,'larch')
console.log('only one outgoing, before, after, old session', before.statusCode,after.statusCode,(await send(l,'GET','account/status')).statusCode)
const b=(await reg(randomUUID(),'cedar')).json()
assert.equal((await send(b,'POST','blocks',{accountId:l.accountId})).statusCode,204)
const newer=after.json().accountId
const seen=async()=>[await lineBlocked(db.pool,newer,b.accountId),(await send(after.json(),'POST','friend-requests',{to:b.accountId,introPromptId:'new_here'})).statusCode]
console.log('late block before release',await seen())
await q("update accounts set handle='closed.'||id where id=$1",l.accountId)
await q("delete from blocks where target=$1",l.accountId)
console.log('late block if removed on release',await seen())
await q("alter table reports drop constraint reports_message_id_fkey")
const f='fshp_'+'f'.repeat(24),m='msg_'+'m'.repeat(24)
await q("insert into friendships(id,account_a,account_b,since) values($1,$2,$3,now()-interval '32 days')",f,...[b.accountId,d.accountId].sort())
await q("insert into messages values($1,$2,$3,'sample',now()-interval '31 days')",m,f,d.accountId)
const report=await send(b,'POST','reports',{targetAccountId:d.accountId,context:'chat',category:'harassment',messageId:m})
assert.equal(report.statusCode,204)
const id=(await q("select id from reports")).rows[0].id
await preserveReport(db.pool,id)
await q("delete from messages where id=$1",m)
console.log('retained evidence',(await q("select preserved,evidence_text='sample' as copied from reports")).rows)
await q("insert into invitations values(repeat('a',64),now()-interval '2 days',now()-interval '1 day')")
console.log('expired invitation stored',(await q("select count(*) from invitations")).rows)
} finally {await app.close();await db.close()}
