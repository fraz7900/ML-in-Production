// From projects/yaarian after npm run build:shared, redirect this file into
// node --import tsx --input-type=module
// PR 61 has no DELETE implementation. Use the actual D-054 action as its specified
// call outcome, then mark the friendship removed. Compare with the actual block
// handler. Only database rows, authentication fixture, clock and media are simulated.
import assert from 'node:assert/strict'
import { registerCalls } from './services/backend/src/calls/routes.ts'
import { registerSafety } from './services/backend/src/safety/routes.ts'
import { Delivery, registerEvents } from './services/backend/src/delivery.ts'
import { registerRooms } from './services/backend/src/rooms/routes.ts'
import { newOpaqueId } from '@yaarian/shared'
import { randomBytes } from 'node:crypto'
import { lockFriendship, lockActiveFriendship } from './services/backend/src/friends.ts'


const x = newOpaqueId('acct'), y = newOpaqueId('acct'), id = newOpaqueId('call')
import {registerChat} from './services/backend/src/chat.ts'
import {registerConsent} from './services/backend/src/consent/routes.ts'
const friendshipId = newOpaqueId('fshp')
async function observe(initial, block, reverse, due) {
  const now = new Date(due ? (initial==='accepted'?1801000:60000) : 10000)
  const action = initial==='accepted'?'end':reverse?'decline':'cancel'
  const live = ['accepted','ringing'].includes(initial)
  let viewer = x, pending = false
  const f = { id: friendshipId, account_a:x, account_b:y, removed_at:null }
  const call = { id, friendship_id:f.id, caller:reverse?y:x, callee:reverse?x:y,
    state:initial, created_at:new Date(0),
    accepted_at:initial==='accepted'?new Date(1000):null, ring_expires_at:new Date(60000) }
  function rows(sql,args) {
    if (sql.includes('FROM sessions')) return [{accountId:viewer, expiresAt:new Date(3000000), checkedAt:now}]
    if (sql.includes('FROM accounts')) return [x,y].map(id=>({id,status:'active',declared_adult:true}))
    if (sql.includes('clock_timestamp() AS now')) return [{now}]
    if (sql.includes('INSERT INTO blocks')) return [{blocker:x}]
    if (sql.includes('FROM blocks')) return block?[{}]:[]
    if (sql.startsWith('UPDATE friendships')) { f.removed_at=now; return [f] }
    if (sql.includes('FROM friendships')) return [f]
    if (sql.includes("FROM calls WHERE state IN") && !live) return []
    if (sql.includes('FROM calls')) return [{...call}]
    if (sql.startsWith('UPDATE calls')) {
      call.state = sql.includes("'ended'")?'ended':sql.includes("'expired'")?'expired':args[1]
      return [{...call}]
    }
    if (sql.startsWith('INSERT INTO room_cleanup')) { pending=true; return [] }
    if (sql.startsWith('DELETE FROM room_cleanup')) { pending=false; return [] }
    if (sql.includes('FROM room_cleanup')) return pending?[{}]:[]
    if (/^(BEGIN|COMMIT|ROLLBACK|UPDATE friend_requests|DELETE FROM consents)/.test(sql) ||
        /FROM (room_provisioning|call_participants|consents)/.test(sql)) return []
    throw Error(sql)
  }
  const pool = {connect:async()=>pool, release(){}, query:async(sql,args)=>({rows:rows(sql.trim(),args)})}
  const app = {addHook(){},register(){},post(path,h){this[path]=h},get(path,h){this[path]=h}}
  const frames=[], other=[], pushes=[], second=[]
  const routes = {get(path,h){this['GET '+path]=h},post(path,h){this['POST '+path]=h},put(path,h){this['PUT '+path]=h}}
  const delivery = new Delivery()
  delivery.standard=(account,p)=>pushes.push([account===y?'peer':'initiator',p])
  for (const [account,list] of [[y,frames],[x,other],[x,second]]) {
    delivery.subscribe(account,async raw=>{ const {v,eventId,...body}=JSON.parse(raw); list.push(body) })
  }
  const services={pool,delivery,config:{CALL_MAX_DURATION_MINUTES:30},media:{async close(){}},rate:{async check(){}}}
  registerEvents(app,pool,delivery,services.rate)
  registerSafety(app,services)
  registerCalls(app,services)
  registerRooms(app,services)
  registerChat(routes,services)
  registerConsent(routes,services)
  const req=body=>({body,params:{callId:id,id:friendshipId},headers:{authorization:'Bearer yr1_'+randomBytes(32).toString('base64url')}})
  const act=a=>app['/v1/calls/:callId/actions'](req({callId:id,action:a}))
  if (block) await app['/v1/blocks'](req({accountId:y}),{code(){return this},send(){}})
  else {
    if (live) {
      try { await act(action) }
      catch(e) {
        if (!(due && initial==='ringing' && e.status===409 && e.code==='ring_expired')) throw e
      }
    }
    f.removed_at=now
  }
  viewer=y
  const get=await app['/v1/calls/:callId'](req())
  async function outcome(p) {
    try { return [200,await p] }
    catch(e) { if(!e.status) throw e; return [e.status,e.code] }
  }
  const end=await outcome(act('end'))
  const token=await outcome(app['/v1/calls/:callId/token'](req()))
  const missing=[404,'not_found']
  for(const [path,body] of [
    ['GET /v1/friendships/:id/messages'],
    ['POST /v1/friendships/:id/messages',{friendshipId,text:'hello'}],
    ['GET /v1/friendships/:id/call-consent'],
    ['PUT /v1/friendships/:id/call-consent',{friendshipId,enabled:true}],
    ['PUT /v1/friendships/:id/call-consent',{friendshipId,enabled:false}],
  ]) assert.deepEqual(await outcome(routes[path](req(body))),missing,path)
  assert.deepEqual(await outcome(app['/v1/calls'](req({friendshipId}))),missing)
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(second,other)
  assert.deepEqual(other,block?[...frames,{type:'block.applied',accountId:y}]:frames)
  assert.deepEqual(token,[403,'not_friends'])
  return {get,end,token,frames,pushes}
}
for(const reverse of [false,true]){
  for(const initial of ['accepted','ringing','ended','declined','cancelled','expired']){
    const live=['accepted','ringing'].includes(initial)
    for(const due of live?[false,true]:[false]){
      const u=await observe(initial,false,reverse,due)
      const b=await observe(initial,true,reverse,due)
      const expired=due && initial==='ringing'
      const expected=expired?'expired':initial==='ringing'?(reverse?'declined':'cancelled'):'ended'
      for(const [obs,state,reason] of [[u,expected,due?'ended':'hangup'],[b,expired?'expired':'ended','ended']]){
        assert.equal(obs.get.state,live?state:initial)
        assert.deepEqual(obs.frames,live?[{type:'call.'+state,callId:id,...(state==='ended'?{reason}:{})}]:[])
        assert.deepEqual(obs.pushes,expired?[[reverse?'initiator':'peer',{kind:'call.missed',friendshipId}]]:[])
        assert.deepEqual(obs.end,obs.get.state==='ended'?[200,obs.get]:[409,obs.get.state==='expired'?'ring_expired':'conflict'])
      }
      if(!live || due) assert.deepEqual(u,b)
      else {
        const rest=({get:{state,...get},end,frames,...other})=>({get,...other})
        assert.deepEqual(rest(u),rest(b))
      }
      console.log('OK',reverse?'callee':'caller',initial,due?'deadline':'')
    }
  }
}
