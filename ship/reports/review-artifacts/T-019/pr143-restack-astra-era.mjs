// Run from projects/yaarian/services/backend with node --import tsx --test /path/to/this.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'
process.env.NODE_ENV='test'
const src = file => import(process.cwd()+'/src/'+file+'.ts')
const {buildApp}=await src('app')
const {readConfig}=await src('config')
const {isolatedDatabase}=await src('test-db')
import {createServer} from 'node:net'
import {createRequire} from 'node:module'
import {createHash} from 'node:crypto'
const {AccessToken}=createRequire(process.cwd()+'/package.json')('livekit-server-sdk')
const secret='x'.repeat(32)
async function postSigned(port,payload){
 const body=JSON.stringify(payload)
 const jwt=new AccessToken('example',secret,{ttl:60})
 jwt.sha256=createHash('sha256').update(body).digest('base64')
 const response=await fetch('http://127.0.0.1:'+port+'/internal/livekit',{method:'POST',body,
   headers:{'content-type':'application/webhook+json',authorization:await jwt.toJwt()}})
 return response.status
}
const {createWorld,joinedEvent}=await src('join-fixtures')
test('no join is served from restored ON before era 2 commits',async()=>{
 const db=await isolatedDatabase()
 const holder=await db.pool.connect()
 let app, ready
 try {
  const w=await createWorld(db.pool)
  const event=joinedEvent(w,'PA_restore')
  const probe=createServer()
  await new Promise(resolve=>probe.listen(0,'127.0.0.1',resolve))
  const chosen=probe.address().port
  await new Promise(resolve=>probe.close(resolve))
  const config=readConfig({DEPLOY_ENV:'staging',LIVEKIT_URL:'wss://voice.example.com',
    LIVEKIT_API_KEY:'example',LIVEKIT_API_SECRET:secret,DISCOVERY_CURSOR_SECRET:secret,DATABASE_URL:db.config.DATABASE_URL,REDIS_URL:db.config.REDIS_URL,
    CONSENT_ERA:'2',LIVEKIT_WEBHOOK_ENABLED:'true',LIVEKIT_ROOM_SCOPE:'exclusive',LIVEKIT_WEBHOOK_PORT:String(chosen)})
  const media={rooms:async()=>[{name:w.id,sid:w.sid,metadata:w.nonce}],participants:async()=>[event.participant],
    removeParticipant:async()=>{},deleteRoom:async()=>{}}
  await holder.query('BEGIN')
  await holder.query('SELECT era FROM consent_era FOR SHARE')
  app=buildApp({config,media,pool:db.pool,maintenance:true,redisPrefix:db.redisPrefix})
  ready=app.ready().then(()=>null,e=>e)
  for(let i=0;i<100&&!app.webhookAddress();i++) await delay(10)
  const port=app.webhookAddress()?.port
  const reply=port && await postSigned(port,event)
  const observed=async()=> (await db.pool.query('SELECT era::int, (SELECT count(*)::int FROM consents) AS consents, (SELECT state FROM livekit_inbox WHERE event_id=$1) AS state, (SELECT work FROM livekit_inbox WHERE event_id=$1) AS work FROM consent_era',[event.id])).rows[0]
  const before=await observed()
  await holder.query('COMMIT')
  assert.equal(await ready,null)
  const after=await observed()
  console.log({reply,before,after})
  assert.equal(after.era,2)
  assert.equal(after.consents,0)
  assert.equal(before.state,null,'webhook processed the join before the restore barrier committed')
 } finally {
  await holder.query('ROLLBACK')
  holder.release()
  await ready
  await app?.close()
  await db.close()
 }
})

