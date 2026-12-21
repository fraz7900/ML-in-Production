// From services/backend run node --import tsx --input-type=module < pr143-astra-close.mjs
import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
import {buildApp, startServer} from './src/app.ts'
import {readConfig} from './src/config.ts'
const config = readConfig({DEPLOY_ENV:'test', LIVEKIT_WEBHOOK_ENABLED:'true', LIVEKIT_WEBHOOK_PORT:'0'})
const pool = {
  on() {},
  async connect() {
    return {release() {}, async query(sql) {
      if (sql.includes('pg_advisory_xact_lock')) await wait(11500)
      return {rows:[{}]}
    }}
  }
}
const app = buildApp({config, pool, maintenance:true})
try {
  await startServer(app, 0)
  await app.close()
} catch (e) {
  console.log('startup rejected', e.code)
  await app.close()
  console.log('closed', !app.server.listening, !app.webhookAddress())
}
await wait(2400)
const address = app.webhookAddress()
if (address) {
  const reply = await fetch('http://127.0.0.1:'+address.port+'/internal/livekit',{method:'POST',headers:{'content-type':'application/webhook+json'},body:'{}'})
  console.log('webhook after close', reply.status)
}
assert.equal(Boolean(address),false,'webhook listening after app.close()')
