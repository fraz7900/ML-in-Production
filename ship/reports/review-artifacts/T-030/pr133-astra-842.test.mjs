// F-T-030-842. Run from projects/yaarian/services/backend after build:shared.
// NODE_ENV=test node --import tsx /path/to/pr133-astra-842.test.mjs
// Mutation control: remove FOR UPDATE at ordering.ts:43. Run the submitted file
// (../../node_modules/.bin/vitest run src/consent-ordering.test.ts) and this file.
// Only this file detects the missing lock. Restore with the inverse edit.
import assert from 'node:assert/strict'
import {randomUUID as uuid} from 'node:crypto'
const {isolatedDatabase}=await import(process.cwd()+'/../../services/backend/src/test-db.ts')
const {transact,lockPairKeys}=await import(process.cwd()+'/../../services/backend/src/db.ts')
const {loadOrderedConsent,decideOrderedConsent}=await import(process.cwd()+'/../../services/backend/src/consent/ordering.ts')
const {OrderedConsentConflict,OrderedConsentReply,OrderedConsentUpdate,orderedConsentFixtures,newOpaqueId}=await import(process.cwd()+'/../../packages/shared/dist/index.js')
const suite=await isolatedDatabase(), db=suite.pool, max=Number.MAX_SAFE_INTEGER
async function pair(){
 const [a,b]=[newOpaqueId('acct'),newOpaqueId('acct')].sort(), id=newOpaqueId('fshp')
 await db.query("INSERT INTO accounts(id,handle,terms_version,declared_adult) VALUES ($1,$3,'2026-12-16',true),($2,$4,'2026-12-16',true)",[a,b,uuid().slice(0,10),uuid().slice(0,10)])
 await db.query("INSERT INTO friendships(id,account_a,account_b,since,warmed_up_at) VALUES ($1,$2,$3,now(),now())",[id,a,b])
 const s={friendshipId:id,account:a,friend:b,era:4,warmedUp:true}
 return [s,{...s,account:b,friend:a}]
}
async function write(s,w,n,on,base,op=uuid(),era=4){
 const body=OrderedConsentUpdate.parse({friendshipId:s.friendshipId,writer:w,writeSeq:n,enabled:on,base,era,op})
 const r=await transact(db,async c=>{
  await lockPairKeys(c,[s.account,s.friend],"shared")
  if(!on)await c.query('SELECT pg_advisory_xact_lock_shared(min(lock_seq),-max(lock_seq)) FROM accounts WHERE id=ANY($1)',[[s.account,s.friend]])
  const rows=await loadOrderedConsent(c,s,w)
  return decideOrderedConsent(c,s,rows,body)
 })
 if(r.kind==='refused')return OrderedConsentConflict.parse(r.conflict).reason
 const {kind,...reply}=r
 assert.equal(kind,'applied')
 assert(!('receipt' in reply.offer))
 OrderedConsentReply.parse({...reply,offer:{...reply.offer,receipt:orderedConsentFixtures.offer.receipt}})
 assert.equal(reply.high,n)
 assert.equal(reply.offer.mine,on)
 return [reply.offer.ownVersion,reply.offer.mutual]
}
const eq=assert.deepEqual
try{
 const [s,f]=await pair(), a=uuid(),b=uuid(),z=uuid(),op=uuid()
 // 11.4 d/j, 1941. Start mutual, missed OFF, newer no-op ON, old OFF, reversal and friend revoke.
 eq(await write(s,a,1,true,0,op),[1,false])
 eq(await write(f,a,1,true,0,op),[1,true])
 eq(await write(s,a,3,true,1),[2,true])
 eq(await write(s,a,2,false,max),'sequence')
 eq(await write(s,a,4,false,0),[3,false])
 eq(await write(s,a,5,true,2),[4,true])
 eq(await write(f,a,2,false,1),[2,false])
 eq(await write(s,a,6,true,2),[5,false])
 // f/1903 & 1961, foreign OFF persists across its own ON, newer local OFF does not hide it.
 eq(await write(s,b,1,false,0,op),[6,false])
 eq(await write(s,b,2,true,0), 'unseen')
 eq(await write(s,b,3,true,3),[7,false])
 eq(await write(s,a,7,false,6),[8,false])
 eq(await write(s,a,8,true,6),[9,false])
 eq(await write(s,z,1,true,6),'unseen')
 eq(await write(s,z,2,true,8),[10,false])
 eq(await write(s,a,9,true,5),'unseen')
 eq(await write(s,a,100,false,max,op,3),'era')
 eq(await write(s,a,100,false,max,op),'duplicate')
 eq(await write(s,a,10,false,max),[11,false])
 const cold={...s,warmedUp:false}, denied=uuid()
 eq(await write(cold,a,12,true,11,denied),'warmup')
 eq(await write(s,a,13,true,11,denied),'duplicate')
 eq(await write(s,a,11,true,11),'sequence')
 eq(await write(s,a,13,true,11),[12,false])
 console.log('11.4 d/j/f, late and duplicate writes, strict replies OK')
 // Different writer on same owner must wait, even with no previous writer row.
 const [locked,peer]=await pair()
 await transact(db,async first=>{
  await lockPairKeys(first,[locked.account,locked.friend],'shared')
  await loadOrderedConsent(first,locked,a)
  const probe=scope=>transact(db,async other=>{
   await lockPairKeys(other,[scope.account,scope.friend],'shared')
   await other.query("SET LOCAL lock_timeout='200ms'")
   return loadOrderedConsent(other,scope,b)
  })
  eq(await probe(peer),{ownVersion:0,high:0})
  await assert.rejects(probe(locked),{code:'55P03'})
 })
 // Simultaneous service on same owner. OFF always wins, one version per accepted write.
 for(let i=0;i<10;i++){
  const [v]=await pair()
  const [on,off]=await Promise.all([write(v,a,101,true,0),write(v,b,1,false,0)])
  eq([on,off],on==='unseen'?['unseen',[1,false]]:[[1,false],[2,false]])
  eq((await db.query('SELECT * FROM consents WHERE friendship_id=$1',[v.friendshipId])).rowCount,0)
 }
 const [v,t]=await pair()
 const c=await db.connect()
 try{
  await c.query('BEGIN')
  await lockPairKeys(c,[v.account,v.friend],'shared')
  await loadOrderedConsent(c,t,a)
  eq(await write(v,a,1,true,0),[1,false])
  eq(await write(v,a,2,false,0),[2,false])
 }finally{await c.query('ROLLBACK');c.release()}
 console.log('same-owner races and peer lock independence OK')
 for(const col of ['own_version','write_stamp']){
  const [u]=await pair(), args=[u.friendshipId,u.account]
  await db.query('UPDATE consent_owners SET '+col+'=9007199254740990, generation=31 WHERE friendship_id=$1 AND account_id=$2',args)
  eq(await write(u,a,max,true,0),[col==='own_version'?max:1,false])
  eq(await write(u,a,max,false,max),'sequence')
  await assert.rejects(write(u,b,1,false,max),{code:'23514'})
  const result=await db.query('SELECT '+col+'::text AS counter,generation::text FROM consent_owners JOIN consents USING(friendship_id,account_id) WHERE friendship_id=$1 AND account_id=$2',args)
  eq(result.rows,[{counter:String(max),generation:'31'}])
  eq((await db.query('SELECT * FROM consent_ops WHERE friendship_id=$1',args.slice(0,1))).rowCount,1)
  eq((await db.query('SELECT * FROM consent_writers WHERE friendship_id=$1',args.slice(0,1))).rowCount,1)
 }
 console.log('safe limits, rollback, nonzero generation OK')
}finally{await suite.close()}

