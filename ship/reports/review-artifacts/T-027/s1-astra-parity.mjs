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
const now = new Date(10000)
async function observe(action, block, due = false) {
  let viewer = x, pending = false
  const f = { id: newOpaqueId('fshp'), account_a:x, account_b:y, removed_at:null }
  const call = { id, friendship_id:f.id, caller:action==='decline'?y:x, callee:action==='decline'?x:y,
    state:action==='end'?'accepted':'ringing', created_at:new Date(0),
    accepted_at:action==='end'?now:null, ring_expires_at:due?now:new Date(60000) }
  function rows(sql,args) {
    if (sql.includes('FROM sessions')) return [{accountId:viewer, expiresAt:new Date(70000), checkedAt:now}]
    if (sql.includes('FROM accounts')) return [x,y].map(id=>({id,status:'active',declared_adult:true}))
    if (sql.includes('clock_timestamp() AS now')) return [{now}]
    if (sql.includes('INSERT INTO blocks')) return [{blocker:x}]
    if (sql.includes('FROM blocks')) return block?[{}]:[]
    if (sql.startsWith('UPDATE friendships')) { f.removed_at=now; return [f] }
    if (sql.includes('FROM friendships')) return [f]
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
  const frames=[], other=[], pushes=[]
  const delivery = new Delivery()
  delivery.standard=(account,p)=>pushes.push([account===y?'peer':'initiator',p.kind])
  for (const [account,list] of [[y,frames],[x,other],[x,[]]]) {
    delivery.subscribe(account,async raw=>{ const {type,reason}=JSON.parse(raw); list.push(reason?[type,reason]:[type]) })
  }
  const services={pool,delivery,config:{CALL_MAX_DURATION_MINUTES:30},media:{async close(){}},rate:{async check(){}}}
  registerEvents(app,pool,delivery,services.rate)
  registerSafety(app,services)
  registerCalls(app,services)
  registerRooms(app,services)
  const req=body=>({body,params:{callId:id},headers:{authorization:'Bearer yr1_'+randomBytes(32).toString('base64url')}})
  const act=a=>app['/v1/calls/:callId/actions'](req({callId:id,action:a}))
  if (block) await app['/v1/blocks'](req({accountId:y}),{code(){return this},send(){}})
  else { await act(action); f.removed_at=now }
  viewer=y
  const state=(await app['/v1/calls/:callId'](req())).state
  async function outcome(p) {
    try { return [200,(await p).state] }
    catch(e) { if(!e.status) throw e; return [e.status,e.code] }
  }
  const end=await outcome(act('end'))
  const token=await outcome(app['/v1/calls/:callId/token'](req()))
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(frames.length,1)
  return {state,end,token,frames,other,pushes}
}
const comparisons=[]
for(const action of ['end','cancel','decline']) {
  const u=await observe(action,false), b=await observe(action,true)
  console.log(action,JSON.stringify({D054:u,block:b}))
  assert.deepEqual(u.token,b.token)
  assert.deepEqual(u.frames,u.other)
  comparisons.push([u,b])
}
console.log('deadline via expireCall',JSON.stringify(await observe('cancel',true,true)))
// F-T-027-104. U3 uses the party check, while chat, consent and call creation
// use the active friendship check. Exercise both with the same removed row.
const old = { id:newOpaqueId('fshp'), account_a:x, account_b:y, removed_at:now }
let status='active'
const db={async query(sql) {
  if(sql.includes('FROM friendships')) return {rows:[old]}
  if(sql.includes('FROM accounts')) return {rows:[{id:x,status:'active'},{id:y,status}]}
  throw Error(sql)
}}
assert.equal((await lockFriendship(db,old.id,y)).friendship,old)
await assert.rejects(lockActiveFriendship(db,old.id,y),{status:404,code:'not_found'})
await assert.rejects(lockFriendship(db,old.id,newOpaqueId('acct')),{status:404,code:'not_found'})
status='suspended'
await assert.rejects(lockFriendship(db,old.id,y),{status:401,code:'unauthorized'})
console.log('removed party lookup OK, active-only lookup 404, non-party 404, suspended party 401')

// F-T-027-101. Unconditional counterexample to literal U5 for live calls.
// A decision changing the scope of U5 requires revisiting this expectation.
const view=({state,end,frames})=>({state,end,frames})
assert.deepEqual(comparisons.map(([u])=>view(u)),comparisons.map(([,b])=>view(b)), 'U5 parity')
