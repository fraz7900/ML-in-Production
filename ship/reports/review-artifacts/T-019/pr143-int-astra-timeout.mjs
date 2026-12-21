// From services/backend run node --import tsx --test /absolute/path/pr143-int-astra-timeout.mjs
// Run the real executable. Simulate a slow first migration without holding the shared advisory lock.
import {createRequire} from 'node:module'
import {spawn} from 'node:child_process'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'
import {createServer} from 'node:net'
if (process.env.PROBE_MIGRATION === 'yes') {
  const {Client}=createRequire(process.cwd()+'/package.json')('pg')
  const query=Client.prototype.query
  let slow=true
  Client.prototype.query=function(...args) {
    const sql=args[0]?.text ?? args[0]
    if(slow && String(sql).includes('pg_advisory_xact_lock(786195022)')) {
      slow=false
      return delay(6100).then(()=>query.apply(this,args))
    }
    if(String(sql).includes('FROM consent_era FOR UPDATE')) process.send(Date.now())
    return query.apply(this,args)
  }
} else {
  process.env.NODE_ENV='test'
  const {isolatedDatabase}=await import(process.cwd()+'/src/test-db.ts')
  const db=await isolatedDatabase()
  const holder=await db.pool.connect()
  try {
    await holder.query('BEGIN')
    await holder.query('SELECT era FROM consent_era FOR SHARE')
    const probe=createServer()
    await new Promise(resolve=>probe.listen(0,'127.0.0.1',resolve))
    const port=probe.address().port
    await new Promise(resolve=>probe.close(resolve))
    const secret='x'.repeat(32)
    const start=Date.now()
    const child=spawn(process.execPath,['--import','tsx','--import',import.meta.url,'src/index.ts'],{
      env:{...process.env, PROBE_MIGRATION:'yes', DEPLOY_ENV:'staging', DATABASE_URL:db.config.DATABASE_URL,
        REDIS_URL:db.config.REDIS_URL, CONSENT_ERA:'2',PORT:'0',LIVEKIT_WEBHOOK_ENABLED:'true',
        LIVEKIT_WEBHOOK_PORT:String(port),LIVEKIT_ROOM_SCOPE:'exclusive',LIVEKIT_API_KEY:'example',
        LIVEKIT_API_SECRET:secret,DISCOVERY_CURSOR_SECRET:secret,LIVEKIT_URL:'wss://voice.example.com'},
      stdio:['ignore','ignore','pipe','ipc'],timeout:18000})
    let stderr='',lockAt
    child.on('message',t=>{lockAt=t})
    child.stderr.on('data',buf=>{stderr+=buf})
    const code=await new Promise(resolve=>child.on('close',resolve))
    console.log({elapsed:Date.now()-start,waitMs:Date.now()-lockAt,code,stderr})
    assert.ok(lockAt)
    assert.equal(code,1)
    assert.equal(stderr,'consent_era_blocked\n')
  } finally {
    await holder.query('ROLLBACK')
    holder.release()
    await db.close()
  }
}
