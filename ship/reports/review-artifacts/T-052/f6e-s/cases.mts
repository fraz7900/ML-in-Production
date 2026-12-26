import {transact} from '../../projects/yaarian/services/backend/src/db.ts'
import {HttpError} from '../../projects/yaarian/services/backend/src/http.ts'
import {execFileSync} from 'node:child_process'
import {writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const old=execFileSync('git',['show','2250a4c2:projects/yaarian/services/backend/src/db.ts'],{encoding:'utf8'})
writeFileSync('data/f6e-s/previous.mts',old.replace('"./http.js"','"../../projects/yaarian/services/backend/src/http.ts"'))
const prev=await import('./previous.mts')
async function run(fn,mode){
 let time=0,trace=[],released=[],after=0,error
 const clock=performance.now
 const original=Error('original')
 const pool={async connect(){return {release(e){released.push(e?.message??'clean')},async query(s){
 trace.push(s)
 if(s==='SELECT 1'){time=400;if(mode==='plainError')throw original}
 if(s.startsWith('SET LOCAL')&&time===400){
 if(mode==='setError')throw original
 if(mode==='setLate')time=1100
 }
 if(s.startsWith('SET CONSTRAINTS')){
 if(['refused','rbFail','rbTimeout','httpFail'].includes(mode))throw original
 if(mode==='lost')throw Object.assign(original,{code:'08006'})
 if(mode==='expiry')throw Error('Query read timeout')
 if(mode==='late')time=1100
 if(mode==='edge')time=999.5
 }
 if(s==='ROLLBACK'){
 if(['rbFail','hookFail'].includes(mode))throw Error('rollback failed')
 if(mode==='rbTimeout')return new Promise(()=>{})
 }
 return {rows:[]}
 }}}}
 performance.now=()=>time
 try{
 await fn(pool,async c=>{await c.query('SELECT 1');if(/http/i.test(mode))throw new HttpError(409,'conflict',true)},{
 transactionTimeoutMs:mode.startsWith('plain')?undefined:1000,
 beforeCommit(){if(mode==='over')time=1000;if(mode.startsWith('hook'))throw original},
 afterCommit(){after++}})
 }catch(e){error=e}finally{performance.now=clock}
 const result=[trace.join('|'),released,error?.message,after]
 console.log(fn===transact?'head':'previous',mode,...result)
 assert.equal(released.length,1)
 if(!['plain','plainHttp','ok','http'].includes(mode))assert(!trace.includes('COMMIT'))
 if(['refused','rbFail','rbTimeout','httpFail','lost','setError','hook','plainError'].includes(mode))assert.equal(error,original)
 return result
}
for(const mode of ['plain','plainHttp','plainError','ok','http','httpFail','setLate','setError','over','late','edge','expiry','lost','refused','rbFail','rbTimeout','hook','hookFail']){
 const result=await run(transact,mode)
 if(mode.startsWith('plain')||mode==='hookFail')assert.deepEqual(result,await run(prev.transact,mode))
}
