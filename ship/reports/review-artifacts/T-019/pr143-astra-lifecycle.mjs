// From services/backend run node --import tsx --input-type=module < pr143-astra-lifecycle.mjs
import assert from 'node:assert/strict'
import {buildApp,startServer} from './src/app.ts'
import {readConfig} from './src/config.ts'
import {isolatedDatabase} from './src/test-db.ts'
const db = await isolatedDatabase()
const lines=[]
const config=readConfig({DEPLOY_ENV:'test',DATABASE_URL:db.config.DATABASE_URL,REDIS_URL:db.config.REDIS_URL,LIVEKIT_WEBHOOK_ENABLED:'true',LIVEKIT_WEBHOOK_PORT:'0'})
const app=buildApp({config,pool:db.pool,redisPrefix:db.redisPrefix,maintenance:true,log:line=>lines.push(line)})
try {
  const port=await startServer(app,0)
  const address=app.webhookAddress()
  assert.equal(address.address,'127.0.0.1')
  assert.notEqual(port,address.port)
  const reply=await fetch('http://127.0.0.1:'+address.port+'/internal/livekit?probe_marker=1',{method:'POST',headers:{'content-type':'application/webhook+json','x-probe':'header_marker'},body:'{}'})
  assert.equal(reply.status,401)
  assert.doesNotMatch(lines.join(''),/127\.0\.0\.1|probe_marker|header_marker|http:|x-probe|internal\/livekit/)
} finally {
  await app.close()
  await db.close()
}
assert.equal(app.webhookAddress(),undefined)
assert.equal(app.server.listening,false)
console.log('maintenance startup, listener separation, logging and normal shutdown passed')
