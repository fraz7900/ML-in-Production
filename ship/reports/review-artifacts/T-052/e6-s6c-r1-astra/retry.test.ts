import { newOpaqueId } from "@yaarian/shared";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { buildApp } from "@src/app.js";
import { lockPairKeys, transact } from "@src/db.js";
import { Delivery } from "@src/delivery.js";
import { RateLimiter } from "@src/limits.js";
import { idleMedia } from "@src/pair-lock-harness.js";
import { sweepPass } from "@src/rooms/sweep.js";
import type { Services } from "@src/services.js";
import { deleteExpiredReports } from "@src/safety/routes.js";
import { suspend } from "@src/staff/decide.js";
import { readReport } from "@src/staff/report.js";
import { callPeople, type Person } from "@src/test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "@src/test-db.js";
import { seedPracticeCall } from "@src/test-practice-call.js";
import { callEraseTables, callEraseWorkSql, eraseCallStep } from "@src/safety/erase/call-step.js";
import { eraseMap } from "@src/safety/erase/map.js";

let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
let app: ReturnType<typeof buildApp>;
let people: ReturnType<typeof callPeople>;
beforeAll(async () => {
  if (skipDbTests) return;
  vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
  suite = await isolatedDatabase();
  app = buildApp({ ...suite, media: idleMedia, config: { ...suite.config, FRIEND_CALLS_ENABLED: true } });
  people = callPeople(app, suite.pool);
});
afterAll(async () => { try { await app?.close(); } finally { await suite?.close(); vi.restoreAllMocks(); } });

const sql = (text: string, values: unknown[] = []) => suite.pool.query(text, values);
const line = (hours: number) => sql("UPDATE erase_line SET line = now() + $1 * interval '1 hour'", [hours]);
const removed = (id: string, hours: number) => sql("UPDATE friendships SET removed_at = now() - $2 * interval '1 hour' WHERE id = $1", [id, hours]);
const step = (id: string) => eraseCallStep(suite.pool, id);
const work = async (id: string) => (await sql(`SELECT ${callEraseWorkSql("f")} AS work FROM friendships f WHERE id = $1`, [id])).rows[0].work;
const snapshot = (ids: string[]) => Promise.all(["calls", "call_participants", "call_refs"].map(async (table) =>
  (await sql(`SELECT xmin::text, to_jsonb(t) AS row FROM ${table} t WHERE ${table === "call_participants" ? "call_id" : "id"}
    = ANY($1) ORDER BY 2`, [ids])).rows));

async function pair(a?: Person) {
  const caller = a ?? await people.person(), callee = await people.person();
  const id = await people.enabled(caller, callee);
  return { id, caller, callee };
}
type Pair = Awaited<ReturnType<typeof pair>>;
async function seed({ id, caller, callee }: Pair, state: string, count = 1): Promise<string[]> {
  const ids = Array.from({ length: count }, () => newOpaqueId("call"));
  await sql(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at, accepted_at)
    SELECT x, $2, $3, $4, $5, now(), now() + interval '1 minute', CASE WHEN $5 IN ('accepted','ended') THEN now() END
    FROM unnest($1::text[]) x`, [ids, id, caller.accountId, callee.accountId, state]);
  await sql(`INSERT INTO call_participants (call_id, account_id, identity)
    SELECT x, a, md5(x || a) FROM unnest($1::text[]) x CROSS JOIN unnest($2::text[]) a`, [ids, [caller.accountId, callee.accountId]]);
  return ids;
}
async function attempts(body: string, act: () => Promise<unknown>) {
  await sql(`CREATE SEQUENCE s6c_tries; CREATE FUNCTION s6c_try() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN PERFORM nextval('s6c_tries'); ${body} RETURN NULL; END $$;
    CREATE TRIGGER s6c_try BEFORE DELETE ON call_participants FOR EACH STATEMENT EXECUTE FUNCTION s6c_try()`);
  try {
    await act();
    return Number((await sql("SELECT last_value FROM s6c_tries")).rows[0].last_value);
  } finally {
    await sql("DROP TRIGGER s6c_try ON call_participants; DROP FUNCTION s6c_try(); DROP SEQUENCE s6c_tries");
  }
}


const timeout="IF currval('s6c_tries')=1 THEN RAISE SQLSTATE '57014'; END IF;";
async function setup(n=2){
 const p=await pair(),ids=await seed(p,"ended",n);
 await removed(p.id,49);await line(-48);return {p,ids}
}
it.each(["55P03","40P01","57014","22012","23503","23505"])("second error %s",async(code)=>{
 const {p,ids}=await setup();
 const lock=["55P03","40P01"].includes(code);
 const body=timeout+"IF currval('s6c_tries')=2 THEN RAISE SQLSTATE '"+code+"' USING CONSTRAINT='room_provisioning_call_id_fkey'; END IF;";
 const n=await attempts(body,async()=>{
  if(lock)expect(await step(p.id)).toEqual({status:"deleted_batch",deleted:1});
  else if(code==="23503")expect(await step(p.id)).toEqual({status:"waits_for_room",deleted:0});
  else await expect(step(p.id)).rejects.toMatchObject({code});
 });
 expect(n).toBe(lock?3:2);
 expect((await snapshot(ids)).map(a=>a.length)).toEqual(lock?[1,2,2]:[2,4,2])
});
it.each(["race","stop","due","room","key"])("between attempts %s",async(which)=>{
 const {p,ids}=await setup();const before=await snapshot(ids);
 let connects=0;
 const pool={connect:async()=>{
 if(++connects===2){
  expect(await snapshot(ids)).toEqual(before);
  if(which==="race")expect((await step(p.id)).deleted).toBe(2);
  if(which==="stop")throw Error("stopped");
  if(which==="due")await line(-50);
  if(which==="room")await sql("INSERT INTO room_cleanup (call_id,retry_at) SELECT unnest($1::text[]),now()",[ids]);
 }
 return suite.pool.connect();
 }};
 const go=()=>eraseCallStep(pool as any,p.id);
 await attempts(timeout,async()=>{
 if(which==="stop")await expect(go()).rejects.toThrow("stopped");
 else if(which==="key"){
 const connect=pool.connect;
 let held;
 pool.connect=async()=>{
 if(connects===1){
 held=await suite.pool.connect();await held.query("BEGIN");
 await lockPairKeys(held,[p.caller.accountId,p.callee.accountId],"shared");
 }
 return connect()
 };
 try{expect(await go()).toEqual({status:"retry_later",deleted:0})}
 finally{if(held){await held.query("ROLLBACK");held.release()}}
 }else expect((await go()).status).toEqual({race:"nothing_left",room:"waits_for_room",due:"not_due"}[which])
 });
 expect(connects).toBe(which==="key"?3:2);
 if(which!=="race")expect(await snapshot(ids)).toEqual(before);
 if(which==="stop")expect((await step(p.id)).deleted).toBe(2)
});
it("retry checks final count if line moves after deleting participants",async()=>{
 const {p,ids}=await setup();const before=await snapshot(ids);
 await sql(`CREATE FUNCTION move_line() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN UPDATE erase_line SET line=now()-interval '51 hours'; RETURN NULL; END $$;
 CREATE TRIGGER move_line AFTER DELETE ON call_participants FOR EACH STATEMENT EXECUTE FUNCTION move_line()`);
 try{
 await attempts(timeout,async()=>{
 const answer=await step(p.id);
 expect.soft(answer).toEqual({status:"not_due",deleted:0});
 expect((await snapshot(ids)).map(a=>a.length)).toEqual([2,4,2])
 });
 }finally{await sql("DROP TRIGGER move_line ON call_participants; DROP FUNCTION move_line()")}
});
it("heavy batches still advance",async()=>{
 const {p,ids}=await setup(2000);
 await sql(`CREATE FUNCTION heavy() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (SELECT count(*) FROM gone)>1 THEN RAISE SQLSTATE '57014'; END IF; RETURN NULL; END $$;
 CREATE TRIGGER heavy AFTER DELETE ON calls REFERENCING OLD TABLE AS gone FOR EACH STATEMENT EXECUTE FUNCTION heavy()`);
 const start=performance.now();
 for(let i=0;i<20;i++)expect((await step(p.id)).deleted).toBe(1);
 console.log("20 steps",performance.now()-start);
 expect((await snapshot(ids)).map(a=>a.length)).toEqual([1980,3960,2000])
})
