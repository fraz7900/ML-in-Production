import {Client} from 'pg'
import assert from 'node:assert/strict'
import {transact as before} from './prior.ts'
import {transact as after} from '../../projects/yaarian/services/backend/src/db.ts'
import {HttpError as oldError} from './http.ts'
import {HttpError as newError} from '../../projects/yaarian/services/backend/src/http.ts'
async function run(tx,kind,deadline=false,real=true){
 const calls=[], releases=[]
 const client=Object.assign(real?new Client():{},{
   async query(req){
    const text=req.text??req
    calls.push([text,req.query_timeout])
    if(kind==='set' && text.startsWith("SET LOCAL statement") && calls.length===3 || kind==='rb' && text==='ROLLBACK'||kind==='timeout'&&text==='SELECT 1'||kind==='lostCommit'&&text==='COMMIT')throw Error('Query read timeout')
    if(kind==='broken'&&text==='SELECT 1')throw Object.assign(Error('broken'),{code:'08006'})
    if(kind==='lateSet'&&text.startsWith('SET LOCAL statement')&&calls.length===3)await new Promise(r=>setTimeout(r,55))
    if(kind==='rbHang'&&text==='ROLLBACK')await new Promise(r=>setTimeout(r,600))
    return {rows:[]}
   },
   release(err){releases.push(err?.message??'ok')}
 })
 const hooks={...(kind==='default'?{}:{statementTimeoutMs:750}),...(deadline?{transactionTimeoutMs:40}:{}),
 beforeCommit(){if(kind==='hook')throw Error('hook')}}
 const result=await tx({connect:async()=>client},async db=>{
    await db.query("SELECT 1")
    if(kind==='commitErr')throw new (tx===before?oldError:newError)(409,"conflict",true)
    if(['rb','rbHang','throw'].includes(kind))throw Error('operation')
    return 'ok'
 },hooks).catch(e=>e.message)
 return {calls,releases,result}
}
for(const real of [true,false])for(const kind of ['default','ok','commitErr','hook','throw','timeout','broken','lostCommit','rb']){
 const b=await run(before,kind,false,real), a=await run(after,kind,false,real)
 assert.deepEqual(a,b)
 console.log('identical',real?'pg config':'wrapper',kind,JSON.stringify(a))
}
for(const kind of ['commitErr','set','lateSet','rb','rbHang','timeout','broken','lostCommit','throw','hook']){
 const r=await run(after,kind,true,false)
 console.log('option',kind,JSON.stringify(r))
 assert.equal(r.releases.length,1)
}
