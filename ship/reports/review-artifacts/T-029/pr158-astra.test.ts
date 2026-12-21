// PR 158. Copy into services/backend/src, run vitest run src/pr158-astra.test.ts.
// For 0bb4e26 also copy deed9da's test-only pair-lock-harness.ts for the Media injection.
// The table gates establish order only. Both are released before checking the wait graphs.
import { processInboxEvent } from "./rooms/join-check.js";
import type { Services } from "./services.js";
import { Delivery, EVENT_PROTOCOL } from "./delivery.js";
import { expireRingingCalls } from "./calls/routes.js";
import { it, expect } from "vitest";
import { PairLockScenario, idleMedia, type Role } from "./pair-lock-harness.js";
import { isolatedDatabase } from "./test-db.js";
import { lockPairKeys, transact } from "./db.js";

function signal() {
  let fire!: () => void;
  const promise = new Promise<void>((resolve) => { fire = resolve; });
  return { fire, promise };
}
async function run(test: (ctx: {
  config: Services["config"]; nonce: string; resume: ReturnType<typeof signal>; s: PairLockScenario; id: string; call: string; closed: ReturnType<typeof signal>;
  end: (role: Role) => ReturnType<PairLockScenario["send"]>;
  a: import("./pair-lock-harness.js").User; b: import("./pair-lock-harness.js").User;
  release: ReturnType<typeof signal>;
}) => Promise<void>) {
  const suite = await isolatedDatabase();
  const closed = signal(), resume = signal(), release = signal();
  let nonce = "";
  const s = new PairLockScenario(suite, {}, { ...idleMedia,
    occupied: async () => true,
    open: async (_, n) => { nonce = n; return "sid"; },
    probe: async () => ({ nonce, sid: "sid" }),
    close: async () => { closed.fire(); await resume.promise; },
  });
  try {
    const [a,b] = await s.users(2);
    const id = await s.callEnabled(a!,b!);
    const setup = s.role("setup");
    const created = await s.send(setup,"POST","/v1/calls",a,{friendshipId:id});
    expect(created.statusCode).toBe(201);
    const call = created.json<{id:string}>().id;
    const action = (role: Role, action: string) => s.send(role,"POST",`/v1/calls/${call}/actions`,b,{callId:call,action});
    expect((await action(setup,"accept")).statusCode).toBe(200);
    await test({s,id,config:suite.config,nonce,resume,call,closed,end:r=>action(r,"end"),a:a!,b:b!,release});
  } finally {
    release.fire(); resume.fire();
    await s.finish();
    await suite.close();
  }
}
it.each(["create", "report", "join", "end"] as const)("1641 first mint and %s must serialize without deadlock", async (other) => {
  await run(async ({s,id,call,a,b,config,nonce,resume,end}) => {
    const holder=s.role("holder"), mint=s.role("mint"), create=s.role("create");
    // B has minted and can join. A has no mapping yet.
    expect((await s.send(s.role("setup"),"POST",`/v1/calls/${call}/token`,b)).statusCode).toBe(200);
    if (other==="join") await holder.pool.query(`
      INSERT INTO livekit_inbox(event_id, kind, event_created_at, room_name, room_sid, identity, participant_sid)
      SELECT 'EV_join','participant_joined',1,call_id,'sid',identity,'PA_b'
      FROM call_participants WHERE call_id=$1 AND account_id=$2`,[call,b.accountId]);
    resume.fire();
    const compete = async () => {
      if(other==="end") return (await end(create)).statusCode;
      if(other==="report") return (await s.send(create,"POST","/v1/reports",a,{
        targetAccountId:b.accountId,category:"other",context:"call",callId:call
      })).statusCode;
      if(other==="join") return processInboxEvent({
        config,pool:create.pool,delivery:new Delivery(undefined),rate:{} as Services["rate"],
        warnRoomCleanup:()=>undefined,media:{...idleMedia,rooms:async()=>[{name:call,sid:"sid",metadata:nonce}]}
      },"EV_join").catch(()=>"check failed");
      return (await s.send(create,"POST","/v1/calls",a,{friendshipId:id})).statusCode;
    };
    // Pause the first mint at the participant INSERT, after the call lock.
    const gate=await s.hold(holder,["LOCK TABLE call_participants IN SHARE MODE"]);
    const token=await s.park(mint,()=>s.send(mint,"POST",`/v1/calls/${call}/token`,a),holder);
    const retry=await s.park(create,compete,mint);
    await gate.release();
    // Capture both directions in one sample before PostgreSQL picks a victim.
    let cycle = false;
    while (!token.done && !retry.done && !cycle) {
      const sample = await holder.pool.query(`
        SELECT m.query AS mint, c.query AS create_call FROM pg_stat_activity m, pg_stat_activity c
        WHERE m.application_name=$1 AND c.application_name=$2
          AND m.pid = ANY(pg_blocking_pids(c.pid)) AND c.pid = ANY(pg_blocking_pids(m.pid))
      `, [mint.appName,create.appName]);
      cycle = sample.rows.length > 0;
      if (cycle) console.log("mutual wait", sample.rows[0].mint.trim().slice(0,36),sample.rows[0].create_call.trim().slice(0,70));
      else await new Promise(resolve=>setTimeout(resolve,10));
    }
    const [m,c]=await Promise.all([token.promise,retry.promise]);
    expect({cycle,mint:m.statusCode,other:c}).toEqual({cycle:false,mint:200,other:{create:409,report:204,join:"allowed",end:200}[other]});
  });
},20000);

it("1642 a concurrent end that read accepted must not pin P while waiting on committed cleanup", async () => {
  await run(async ({s,a,b,call,end,closed,release}) => {
    const holder=s.role("holder"), first=s.role("first"), second=s.role("second"), barrier=s.role("barrier"), block=s.role("block");
    const gate=await s.hold(holder,["LOCK TABLE room_cleanup IN SHARE MODE"]);
    await s.park(first,()=>end(first),holder);
    // Queue an exclusive waiter so the second end reads the live row, but only gets P after close starts.
    await s.park(barrier,()=>transact(barrier.pool,async db=>{
      await lockPairKeys(db,[a.accountId,b.accountId],"exclusive");
      await release.promise;
    }),first);
    const repeat=await s.park(second,()=>end(second),barrier);
    await gate.release();
    await closed.promise;
    release.fire();
    await s.waitBlocked(second,first,repeat);
    const result=await s.observe(block,second,()=>s.send(block,"POST","/v1/blocks",a,{accountId:b.accountId}));
    const state=await holder.pool.query("SELECT state FROM calls WHERE id=$1",[call]);
    expect(state.rows).toEqual([{state:"ended"}]);
    expect(await s.blockedBackends(second,first)).toHaveLength(1);
    expect(result.kind).toBe("completed");
    if(result.kind==="completed") expect((await result.response).statusCode).toBe(204);
  });
},20000);

it("1643 socket ring authorization holds A,A,P before waiting on the recipient session",async()=>{
  const suite=await isolatedDatabase();
  const s=new PairLockScenario(suite,{CALL_RING_TIMEOUT_SECONDS:60});
  try {
    const [a,b]=await s.users(2);
    const id=await s.callEnabled(a!,b!);
    const ring=s.role("ring"), holder=s.role("holder");
    await ring.app.ready();
    const ws=await ring.app.injectWS("/v1/events",{headers:{"sec-websocket-protocol":EVENT_PROTOCOL+", "+b!.sessionToken}});
    try {
      const gate=await s.hold(holder,[["SELECT 1 FROM sessions WHERE account_id=$1 FOR UPDATE",[b!.accountId]]]);
      const post=s.start(()=>s.send(ring,"POST","/v1/calls",a,{friendshipId:id}));
      await s.waitBlocked(ring,holder);
      const waiting=await s.blockedBackends(ring,holder);
      const sample=await suite.pool.query(`
        SELECT query, (SELECT count(*)::int FROM pg_locks l WHERE l.pid=a.pid AND locktype='advisory'
          AND objsubid=2 AND granted AND mode='ShareLock') AS held
        FROM pg_stat_activity a WHERE pid=ANY($1)`,[waiting]);
      await gate.release();
      expect((await post.promise).statusCode).toBe(201);
      expect(sample.rows).toEqual([{query:expect.stringMatching(/FROM sessions .*FOR SHARE/),held:3}]);
    } finally { ws.terminate(); }
  } finally { await s.finish(); await suite.close(); }
},20000);

it.each(["accept","sweep"])("end queued behind %s sees the committed state",async(other)=>{
  const suite=await isolatedDatabase();
  const s=new PairLockScenario(suite,{CALL_RING_TIMEOUT_SECONDS:60});
  try {
    const [a,b]=await s.users(2);
    const id=await s.callEnabled(a!,b!);
    const first=s.role("first"), second=s.role("second"), holder=s.role("holder");
    const created=await s.send(s.role("setup"),"POST","/v1/calls",a,{friendshipId:id});
    expect(created.statusCode).toBe(201);
    const callId=created.json<{id:string}>().id;
    const act=(r:Role,action:string)=>s.send(r,"POST",`/v1/calls/${callId}/actions`,b,{callId,action});
    if(other==="accept"){
      const gate=await s.hold(holder,[["SELECT 1 FROM calls WHERE id=$1 FOR UPDATE",[callId]]]);
      const accept=await s.park(first,()=>act(first,"accept"),holder);
      const end=await s.park(second,()=>act(second,"end"),first);
      await gate.release();
      expect((await accept.promise).statusCode).toBe(200);
      expect((await end.promise).json()).toMatchObject({state:"ended"});
    }else{
      await suite.pool.query("UPDATE calls SET created_at=now()-interval '90 seconds',ring_expires_at=now()-interval '30 seconds' WHERE id=$1",[callId]);
      const gate=await s.hold(holder,["LOCK TABLE room_cleanup IN SHARE MODE"]);
      const sweep=await s.park(first,()=>expireRingingCalls({pool:first.pool,config:suite.config,
        delivery:new Delivery(undefined),media:idleMedia,rate:{} as Services["rate"],warnRoomCleanup:()=>undefined}),holder);
      const end=await s.park(second,()=>act(second,"end"),first);
      await gate.release();
      await sweep.promise;
      expect((await end.promise).json()).toEqual({error:"ring_expired"});
    }
    expect((await suite.pool.query("SELECT state FROM calls WHERE id=$1",[callId])).rows)
      .toEqual([{state:other==="accept"?"ended":"expired"}]);
  }finally{await s.finish(); await suite.close();}
},20000);
