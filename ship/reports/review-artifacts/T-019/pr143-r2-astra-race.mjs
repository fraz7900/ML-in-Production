// In services/backend run NODE_ENV=test node --import tsx --input-type=module < this-file
import assert from 'node:assert/strict'
import {Server} from 'node:net'
import {setTimeout as wait} from 'node:timers/promises'
import {buildApp} from './src/app.ts'
import {readConfig} from './src/config.ts'
const config=readConfig({DEPLOY_ENV:'test',LIVEKIT_WEBHOOK_ENABLED:'true',LIVEKIT_WEBHOOK_PORT:'0'})
const {listen,close}=Server.prototype
const listeners=new Map()
Server.prototype.listen=function(...args){
  const item={calls:0,release:()=>listen.apply(this,args)}
  listeners.set(this,item)
  return this
}
Server.prototype.close=function(...args){
  if(listeners.has(this)) listeners.get(this).calls++
  return close.apply(this,args)
}
const gates=[]
for(const mode of ['bind','migration','migration-reject']){
 const gate=Promise.withResolvers()
 const pool={on(){},async connect(){await gate.promise; return {release(){},async query(){return {rows:[{}]}}}}}
 const app=buildApp({config,pool,maintenance:mode!=='bind'})
 const routes=[]
 app.addHook('onRoute',r=>routes.push(r.url))
 gates.push({mode,gate,app,routes,ready:assert.rejects(app.ready(),{code:'FST_ERR_PLUGIN_TIMEOUT'})})
}
await Promise.all(gates.map(x=>x.ready))
assert.equal(listeners.size,1)
let completed=0
const pending=gates.flatMap(({app})=>[app.close(),app.close()].map(p=>p.then(()=>completed++)))
await wait(250)
assert.equal(completed,0)
for(const {gate,mode} of gates) mode==='migration-reject'?gate.reject(new Error('migration failed')):gate.resolve()
for(const item of listeners.values()) item.release()
await Promise.all(pending)
await wait(100)
assert.equal(completed,6)
assert.equal(listeners.size,1)
for(const [srv,item] of listeners){assert.equal(item.calls,1);assert.equal(srv.listening,false)}
for(const {routes,app} of gates){
 assert.equal(app.webhookAddress(),undefined)
 assert.equal(routes.some(url=>url.startsWith('/v1/calls')),false)
}
console.log('All six closes waited then resolved. One bind, one listener close, no live listener or late call routes.')
