// services/backend: node --import tsx --test /path/pr143-int-astra-close.mjs
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'
import test from 'node:test'
process.env.NODE_ENV='test'
const {isolatedDatabase}=await import(process.cwd()+'/src/test-db.ts')
const {buildApp}=await import(process.cwd()+'/src/app.ts')
for (const phase of ['migration','reset','ordinary']) test(phase,async()=>{
 const db=await isolatedDatabase()
 let release, entered
 const gate=new Promise(resolve=>release=resolve)
 const held=new Promise(resolve=>entered=resolve)
 let count=0
 const pool=new Proxy(db.pool,{get(target,key){
   if(key==='connect') return async()=>{
     const client=await target.connect()
     if(++count===1 && phase==='migration'){entered(); await gate}
     return client
   }
   const v=target[key]
   return typeof v==='function'?v.bind(target):v
 }})
 try {
  if(phase!=='migration'){
   await db.pool.query('CREATE FUNCTION slow_reset() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM pg_sleep('+(phase==='ordinary'?'1':'11')+'); RETURN NULL; END $$')
   await db.pool.query('CREATE TRIGGER slow_reset BEFORE DELETE ON consents FOR EACH STATEMENT EXECUTE FUNCTION slow_reset()')
  }
  const app=buildApp({pool,maintenance:true,config:{...db.config,CONSENT_ERA:2,LIVEKIT_WEBHOOK_ENABLED:true,LIVEKIT_WEBHOOK_PORT:0}})
  const ready=app.ready().then(()=> 'ok',e=>e.code)
  if(phase==='migration') await held
  if(phase==='ordinary') await delay(400)
  else console.log(phase,await ready)
  const close1=app.close(),close2=app.close()
  await delay(150)
  release()
  const closes=await Promise.allSettled([close1,close2])
  const era=(await db.pool.query('SELECT era::int FROM consent_era')).rows[0].era
  console.log({phase,closes,era,count,listener:app.webhookAddress(),ready:await ready})
  assert.equal(app.webhookAddress(),undefined)
  assert.equal(era,phase==='migration'?1:2,'do not begin the reset after onClose has already started')
 } finally {release();await db.close()}
})
