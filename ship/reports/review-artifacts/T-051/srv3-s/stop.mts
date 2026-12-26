// Run from projects/yaarian via YAARIAN_TEST_DATABASE=yaarian_srv3s_test DEPLOY_ENV=test node --import tsx ../../data/srv3-s/stop.mts
import {buildApp,startServer} from '../../projects/yaarian/services/backend/src/app.ts'
import {isolatedDatabase} from '../../projects/yaarian/services/backend/src/test-db.ts'
import {Revocations} from '../../projects/yaarian/services/backend/src/auth/revocations.ts'
import {randomUUID} from 'node:crypto'
import {setTimeout as sleep} from 'node:timers/promises'
import assert from 'node:assert/strict'
const suite=await isolatedDatabase()
const rejected=[]
process.on('unhandledRejection',e=>rejected.push(String(e)))
async function probe(mode){
 const app=buildApp({config:suite.config,redisPrefix:suite.redisPrefix,maintenance:true})
 const original=Revocations.prototype.listen
 const ready=Promise.withResolvers()
 let rev, listens=0
 Revocations.prototype.listen=async function(){
  rev=this
  if(mode==='slow'){
   const connect=this.pool.connect.bind(this.pool)
   this.pool.connect=async function(){
    const c=await connect()
    const query=c.query.bind(c)
    c.query=async function(sql,...args){
     const result=await query(sql,...args)
     if(String(sql).startsWith('LISTEN')){
      listens++
      ready.resolve()
      await sleep(11600)
     }
     return result
    }
    return c
   }
  }
  return original.call(this)
 }
 const port=await startServer(app,0)
 const made=await app.inject({method:'POST',url:'/v1/accounts',payload:{installId:randomUUID(),handle:mode+'user',clientVersion:'1.0.0',acceptedTermsVersion:'2026-12-16',declaredAdult:true}})
 assert.equal(made.statusCode,201)
 const ws=new WebSocket('ws://127.0.0.1:'+port+'/v1/events',['yaarian.v1',made.json().sessionToken])
 ws.onopen=()=>ready.resolve()
 ws.onerror=()=>console.log(mode,'error')
 ws.onclose=e=>console.log(mode,'closed',e.code)
 await Promise.race([ready.promise,sleep(8000,undefined,{ref:false}).then(()=>{throw Error('not ready')})])
 const start=Date.now()
 const shutdown=app.close().then(()=>'ok',e=>e.code)
 const timer=AbortSignal.timeout(61000)
 const result=await Promise.race([shutdown,new Promise(resolve=>timer.onabort=()=>resolve('timeout'))])
 console.log(mode,result,Date.now()-start,'ms','listeners',listens,'pool ending',rev.pool.ending,'client held',!!rev.client,'unhandled',rejected.length)
 if(result!=='ok')process.exitCode=1
 if(rev.client)await rev.close()
 console.log('after release',await shutdown)
 Revocations.prototype.listen=original
}
try{for(const mode of process.argv.slice(2))await probe(mode)}
finally{await suite.close()}
