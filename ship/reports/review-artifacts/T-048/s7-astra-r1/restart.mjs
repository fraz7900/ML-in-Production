// Run in services/backend via node --import tsx <path>. No shared service changes.
import net from 'node:net'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
process.env.DEPLOY_ENV='test'
const {isolatedDatabase}=await import(process.cwd()+'/src/test-db.ts')
const db=await isolatedDatabase()
const url=new URL(db.config.DATABASE_URL)
const host='127.0.0.1'
assert.equal(url.hostname,host)
const upstream=Number(url.port)||5432
const tag='astra_'+randomUUID()
url.searchParams.set('application_name',tag)
const clients=new Set()
let down=true, refused=0, sweep=0, listen=0, loseCommit=false, lost=0
const proxy=net.createServer(front=>{
  front.on('error',()=>front.destroy())
  if(down){refused++;front.resetAndDestroy();return}
  const back=net.connect(upstream,host)
  clients.add(front)
  front.on('close',()=>{clients.delete(front);back.destroy()})
  back.on('close',()=>front.destroy())
  back.on('error',()=>back.destroy())
  let renewing=false,drop=false
  front.on('data',buf=>{
    if(buf.includes('FROM room_cleanup WHERE retry_at')) sweep++
    if(buf.includes('LISTEN yaarian_session_revocation')) listen++
    if(buf.includes('UPDATE sessions')) renewing=true
    if(renewing && loseCommit && buf.includes('COMMIT')){drop=true;loseCommit=false}
    back.write(buf)
  })
  back.on('data',buf=>{
    if(drop){if(buf.includes('COMMIT'))lost++;front.destroy();return}
    front.write(buf)
  })
})
async function port(s){s.listen(0,host);await once(s,'listening');return s.address().port}
url.port=String(await port(proxy))
const probe=net.createServer()
const api=await port(probe)
probe.close()
const root='http://'+host+':'+api
let out='',err='',child,exit
function launch(){
  out=err=''
  child=spawn(process.execPath,['--import','tsx','--import',fileURLToPath(new URL('./throw.mjs',import.meta.url)),'src/index.ts'],{
    env:{...process.env,PORT:String(api),DATABASE_URL:url.href,REDIS_URL:db.config.REDIS_URL},
    stdio:['ignore','pipe','pipe','ipc']})
  child.stdout.on('data',b=>out+=b)
  child.stderr.on('data',b=>err+=b)
  exit=once(child,'close')
}
async function until(f){for(let i=0;i<200;i++){if(await f())return;await sleep(50)}throw Error('timeout '+f)}
let token
function request(path,method='GET',body){
  const headers=body?{'content-type':'application/json'}:token?{authorization:'Bearer '+token}:{}
  return fetch(root+path,{headers,method,body:JSON.stringify(body),signal:AbortSignal.timeout(5000)})
}
async function socket(){
 const ws=new WebSocket('ws://'+host+':'+api+'/v1/events',['yaarian.v1',token])
 await once(ws,'open',{signal:AbortSignal.timeout(4000)})
 return ws
}
const renew=()=>request('/v1/session/renew','POST')
const expires=async()=> (await db.pool.query('SELECT expires_at FROM sessions')).rows[0].expires_at.getTime()
let locker,ws
try{
 launch()
 console.log('unavailable startup',await exit,err.trim())
 down=false
 launch()
 await until(()=>request('/healthz').then(r=>r.ok,()=>false))
 const reg=await request('/v1/accounts','POST',{handle:'ast_probe',installId:randomUUID(),clientVersion:'1.0.0',acceptedTermsVersion:'2026-01-01',declaredAdult:true})
 assert.equal(reg.status,201)
 token=(await reg.json()).sessionToken
 ws=await socket()
 await sleep(150)
 const before=await expires()
 loseCommit=true
 const response=await renew()
 console.log('COMMIT reply dropped',lost,'stored',await expires()>before,'http',response.status,'internal',(await response.json()).error==='internal','retry',(await renew()).status)
 locker=await db.pool.connect()
 await locker.query('BEGIN')
 await locker.query('SELECT 1 FROM sessions FOR UPDATE')
 const pending=renew().then(r=>r.status,()=>-1)
 await until(async()=> (await db.pool.query("SELECT 1 FROM pg_stat_activity WHERE application_name=$1 AND wait_event_type='Lock'",[tag])).rowCount>0)
 down=true
 console.log('cutting sockets',clients.size)
 for(const c of clients)c.resetAndDestroy()
 console.log('interrupted',await pending)
 await locker.query('ROLLBACK')
 locker.release()
 locker=null
 await until(()=>ws.readyState===3)
 const count=refused
 const unavailable=await renew()
 await sleep(2250)
 console.log('offline',unavailable.status,'refusals incl timer',refused-count,'health',(await request('/healthz')).status,'internal lines',out.split('\n').filter(s=>s==='{"error":"internal"}').length)
 down=false
 const n=sweep
 await until(()=>sweep>=n+2)
 console.log('resumed maintenance',sweep-n,'renew',(await renew()).status)
 ws=await socket()
 console.log('listener registrations',listen,'signout',(await request('/v1/session','DELETE')).status)
 await until(()=>ws.readyState===3)
 console.log('revocation closed socket, no unexpected stderr',err==='', 'no db details',!/127\.0\.0\.1|postgres|UPDATE sessions|yaarian_t009_test/i.test(out))
 child.send('throw')
 console.log('programming error',await exit,err.trim())
}finally{
 ws?.close()
 if(locker){await locker.query('ROLLBACK');locker.release()}
 if(child?.exitCode===null){child.kill('SIGTERM');await exit}
 for(const c of clients)c.destroy()
 proxy.close()
 await db.close()
}
