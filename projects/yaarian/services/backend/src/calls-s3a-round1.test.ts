// T-029 S3a round-1 fixes (Astra review of PR #158, repros committed as tests first).
// F-T-029-1641: the first mint (call FU, then the call_participants insert's implicit KEY SHARE on the account) must not deadlock
// with a call create, a report or a join check. Historically those held an account row share and waited on the call; call create
// dropped it in S5c, the join check in S5d-1 and the report in S5d-2.
// F-T-029-1643: the ring's socket authorization takes A and P before the recipient's session row (design section 3).
import { processInboxEvent } from "./rooms/join-check.js";
import type { Services } from "./services.js";
import { Delivery, EVENT_PROTOCOL } from "./delivery.js";
import { it, expect } from "vitest";
import { PairLockScenario, idleMedia, type Role } from "./pair-lock-harness.js";
import { isolatedDatabase } from "./test-db.js";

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
    // S5a (D-155 item 2, a schedule change): a report takes no account FOR UPDATE and no call-row lock (reports.call_id references
    // call_refs), so it no longer queues behind the parked mint. It must complete while the mint is parked; the other three still queue.
    const retry = other === "report" ? s.start(compete) : await s.park(create, compete, mint);
    if (other === "report") await s.until("the report completes while the mint is parked", async () => retry.done);
    // D-215: the competitor waits on the mint (its account lock or the call row), and the mint never waits on the competitor.
    const direction = await holder.pool.query(`
      SELECT c.pid = ANY(pg_blocking_pids(m.pid)) AS mint_waits_competitor, m.pid = ANY(pg_blocking_pids(c.pid)) AS competitor_waits_mint
      FROM pg_stat_activity m, pg_stat_activity c WHERE m.application_name=$1 AND c.application_name=$2
    `, [mint.appName,create.appName]);
    expect(direction.rows.some((row: {mint_waits_competitor:boolean}) => row.mint_waits_competitor)).toBe(false);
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
