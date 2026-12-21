// From services/backend run node --import tsx --input-type=module < pr143-astra-config.mjs
import assert from 'node:assert/strict'
import {readConfig} from './src/config.ts'
let checks=0
for (const DEPLOY_ENV of ['production','staging']) for (const NODE_ENV of ['test','development','production']) {
  const valid={DEPLOY_ENV,NODE_ENV,DATABASE_URL:'postgresql://localhost/example',REDIS_URL:'redis://localhost',LIVEKIT_URL:'wss://voice.example.com',LIVEKIT_API_KEY:'fixture',LIVEKIT_API_SECRET:'x'.repeat(32),DISCOVERY_CURSOR_SECRET:'y'.repeat(32),LIVEKIT_ROOM_SCOPE:'exclusive',LIVEKIT_WEBHOOK_ENABLED:'true'}
  assert.equal(readConfig(valid).LIVEKIT_SWEEP_ENABLED,false)
  for (const [key,values] of Object.entries({
    LIVEKIT_WEBHOOK_ENABLED:['',' ','TRUE','True',' true','true ',undefined,'false'],
    LIVEKIT_SWEEP_ENABLED:['',' ','TRUE','false ',' false','FALSE','true'],
    LIVEKIT_ROOM_SCOPE:['',' ','EXCLUSIVE',' exclusive','exclusive ','own_calls',undefined],
    LIVEKIT_WEBHOOK_PORT:['',' ','0','-0',' 3000 ','3e3','65536','1.5'],
    DEPLOY_ENV:['',' ','PRODUCTION','staging ',' production']
  })) for (const value of values) {
    assert.throws(()=>readConfig({...valid,[key]:value}))
    checks++
  }
}
console.log(checks,'invalid configurations rejected')
for (const DEPLOY_ENV of ['development','test']) {
  assert.equal(readConfig({DEPLOY_ENV,PORT:'3001'}).PORT,3001)
}
