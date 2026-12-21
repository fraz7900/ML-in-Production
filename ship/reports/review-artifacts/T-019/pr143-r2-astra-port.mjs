// In services/backend run NODE_ENV=test node --import tsx --input-type=module < this-file
import assert from 'node:assert/strict'
import {readConfig} from './src/config.ts'
for(const DEPLOY_ENV of ['staging','production']){
 const base={DEPLOY_ENV,DATABASE_URL:'postgresql://localhost/example',REDIS_URL:'redis://localhost',LIVEKIT_URL:'wss://voice.example.com',LIVEKIT_API_KEY:'fixture',LIVEKIT_API_SECRET:'x'.repeat(32),DISCOVERY_CURSOR_SECRET:'y'.repeat(32),LIVEKIT_ROOM_SCOPE:'exclusive',LIVEKIT_WEBHOOK_ENABLED:'true'}
 assert.equal(readConfig(base).LIVEKIT_WEBHOOK_PORT,3001)
 for(const override of [{PORT:'3001'}, {LIVEKIT_WEBHOOK_PORT:'3000'}, ...['4000','4e3','0xfa0'].map(port=>({PORT:'4000',LIVEKIT_WEBHOOK_PORT:port}))]){
  assert.throws(()=>readConfig({...base,...override}),/livekit_webhook_port_conflict/)
 }
 console.log(DEPLOY_ENV,'valid control and five enabled conflict checks passed')
}
for(const DEPLOY_ENV of ['development','test']){
 for(const LIVEKIT_WEBHOOK_ENABLED of [undefined,'false']){
  const base={DEPLOY_ENV,LIVEKIT_WEBHOOK_ENABLED}
  for(const PORT of ['0','4000']) assert.equal(readConfig({...base,PORT,LIVEKIT_WEBHOOK_PORT:PORT}).PORT,Number(PORT))
  assert.equal(readConfig({...base,PORT:'3001'}).PORT,3001)
 }
 console.log(DEPLOY_ENV,'six disabled port checks passed')
}
