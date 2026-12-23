import { it, expect } from "../projects/yaarian/node_modules/vitest/dist/index.js"
import { newOpaqueId, RegisterResponse } from "../projects/yaarian/packages/shared/dist/index.js"
import { randomUUID } from "node:crypto"
import { isolatedDatabase } from "../projects/yaarian/services/backend/src/test-db.js"
import { buildApp, startServer, createAppPool } from "../projects/yaarian/services/backend/src/app.js"
import { roomStub } from "../projects/yaarian/services/backend/src/test-room-media.js"

it("ten queued closes, one free slot, action races, event counts across multiple ticks and a simultaneous burst", async () => {
  const s = await isolatedDatabase()
  const m = createAppPool(s.config.DATABASE_URL,3)
  const held = Promise.withResolvers<void>()
  const closing:string[] = [], missed:string[] = [], frames:string[][] = [[],[]], sockets:WebSocket[] = []
  const app = buildApp({config:s.config, redisPrefix:s.redisPrefix, maintenance:true,
    pools:{maintenance:m, delivery:s.pool, foreground:s.pool, preAuth:s.pool},
    media:{...roomStub().media,close:async id=>{closing.push(id);await held.promise}},
    push:{standard:async (a,p)=>{if(p.kind==="call.missed")missed.push(a)}, voip:async()=>{} }})
  let spare, gate
  try {
    const port=await startServer(app,0)
    const users=[]
    for(let i=0;i<2;i++){
      const u=RegisterResponse.parse((await app.inject({method:"POST",url:"/v1/accounts",
        payload:{installId:randomUUID(),handle:"astra_"+i,clientVersion:"1.0.0",acceptedTermsVersion:"2026-12-16",declaredAdult:true}})).json())
      users.push(u)
      const ws=new WebSocket("ws://127.0.0.1:"+port+"/v1/events",["yaarian.v1",u.sessionToken])
      sockets.push(ws)
      ws.onmessage=e=>{const f=JSON.parse(String(e.data));if(f.type==="call.expired")frames[i].push(f.callId)}
      await new Promise((ok,fail)=>{ws.onopen=ok;ws.onerror=fail})
    }
    const [a,b]=users, fid=newOpaqueId("fshp"), id=newOpaqueId("call")
    await s.pool.query("INSERT INTO friendships(id,account_a,account_b,since) VALUES($1,$2,$3,now())",[fid,...[a.accountId,b.accountId].sort()])
    await s.pool.query(`WITH old AS (INSERT INTO calls(id,friendship_id,caller,callee,state,created_at,ring_expires_at)
      SELECT 'old'||i,$1,$2,$3,'ended',now()-interval '1 day',now() FROM generate_series(1,10) i RETURNING id)
      INSERT INTO room_cleanup(call_id) SELECT id FROM old`,[fid,a.accountId,b.accountId])
    await expect.poll(()=>closing.length,{timeout:3000}).toBe(1)
    spare=await m.connect()
    const start=performance.now()
    await s.pool.query("INSERT INTO calls(id,friendship_id,caller,callee,created_at,ring_expires_at) VALUES($1,$2,$3,$4,now()-interval '2 seconds',now())",[id,fid,a.accountId,b.accountId])
    await expect.poll(()=>[frames,missed],{timeout:2000,interval:20}).toEqual([[[id],[id]],[b.accountId]])
    console.log("expiry notifications ms",Math.round(performance.now()-start))
    expect((await s.pool.query("SELECT count(*)::int n FROM room_cleanup")).rows[0].n).toBe(11)
    spare.release();spare=undefined
    const second=newOpaqueId("call")
    gate=await s.pool.connect()
    await gate.query("BEGIN")
    await gate.query("LOCK TABLE room_cleanup IN SHARE MODE")
    await s.pool.query("INSERT INTO calls(id,friendship_id,caller,callee,created_at,ring_expires_at) VALUES($1,$2,$3,$4,now()-interval '2 seconds',now())",[second,fid,a.accountId,b.accountId])
    await expect.poll(async()=> (await s.pool.query("SELECT 1 FROM pg_locks WHERE relation='room_cleanup'::regclass AND NOT granted AND database=(SELECT oid FROM pg_database WHERE datname=current_database())")).rowCount,{timeout:2500}).toBe(1)
    const actions=["cancel","accept","decline","block"].map(async action=>{
      const u=action==="cancel"?a:b
      const block=action==="block"
      return (await app.inject({method:"POST",url:block?"/v1/blocks":"/v1/calls/"+second+"/actions",
        headers:{authorization:"Bearer "+u.sessionToken},payload:block?{accountId:a.accountId}:{callId:second,action}})).statusCode
    })
    await expect.poll(async()=> (await s.pool.query("SELECT count(*)::int n FROM pg_stat_activity WHERE application_name=current_schema() AND wait_event_type='Lock'")).rows[0].n,{timeout:2000}).toBeGreaterThan(0)
    await gate.query("COMMIT");gate.release();gate=undefined
    expect(await Promise.all(actions)).toEqual([409,409,409,204])
    const pairs=Array.from({length:51},()=>[newOpaqueId("acct"),newOpaqueId("acct")].sort().concat(newOpaqueId("fshp"),newOpaqueId("call")))
    for (const [x,y,f] of pairs) {
      await s.pool.query("INSERT INTO accounts(id,handle,terms_version,declared_adult) VALUES($1,$1,current_date,true),($2,$2,current_date,true)",[x,y])
      await s.pool.query("INSERT INTO friendships(id,account_a,account_b,since) VALUES($1,$2,$3,now())",[f,x,y])
    }
    await s.pool.query(`INSERT INTO calls(id,friendship_id,caller,callee,created_at,ring_expires_at)
      SELECT id,f,x,y,now()-interval '2 seconds',now() FROM unnest($1::text[],$2::text[],$3::text[],$4::text[]) AS p(x,y,f,id)`,[0,1,2,3].map(i=>pairs.map(p=>p[i])))
    const remaining=async()=> (await s.pool.query("SELECT count(*)::int n FROM calls WHERE state='ringing'")).rows[0].n
    const t=performance.now()
    await expect.poll(remaining,{timeout:4500,interval:25}).toBe(0)
    console.log("51 simultaneous rings last expiry ms",Math.round(performance.now()-t))
    expect(frames).toEqual([[id,second],[id,second]])
    expect(missed.filter(x=>x===b.accountId)).toHaveLength(2)
    expect(missed).not.toContain(a.accountId)
    expect(closing).toHaveLength(1)
  } finally {
    if(gate){await gate.query("ROLLBACK");gate.release()}
    spare?.release();held.resolve();sockets.forEach(ws=>ws.close())
    await app.close();await m.end();await s.close()
  }
},30000)
