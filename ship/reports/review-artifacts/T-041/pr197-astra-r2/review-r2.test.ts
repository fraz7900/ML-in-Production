// T-041 S2 (tasks/T-041.md): the tables for practice calls. Migration 026 only: no route and no server code.
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";

import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { migrate } from "../../projects/yaarian/services/backend/src/db.js";
import { isolatedDatabase, skipDbTests } from "../../projects/yaarian/services/backend/src/test-db.js";

const MIGRATION = "026_talk_requests.sql";
const T0 = "2026-12-02T00:00:00Z";
const at = (minutes: number) => new Date(Date.parse(T0) + minutes * 60_000).toISOString();
const DIGEST = "a".repeat(64);
type Row = Record<string, unknown>;

const insert = (db: Pick<Pool, "query">, table: string, row: Row) => db.query(
  `INSERT INTO ${table} (${Object.keys(row).join(", ")}) VALUES (${Object.keys(row).map((_, i) => `$${i + 1}`).join(", ")})`,
  Object.values(row));
const refused = (query: Promise<unknown>, constraint: string) => expect(query).rejects.toMatchObject({ constraint });
const id = (prefix: string) => `${prefix}_${randomUUID().replaceAll("-", "")}`;

async function account(db: Pool): Promise<string> {
  const acct = id("acct");
  await insert(db, "accounts", { id: acct, handle: acct.slice(0, 24), terms_version: "2026-12-16", declared_adult: true });
  return acct;
}
async function friendship(db: Pool, a: string, b: string): Promise<string> {
  const fshp = id("fshp");
  const [account_a, account_b] = [a, b].sort();
  await insert(db, "friendships", { id: fshp, account_a, account_b, since: T0 });
  return fshp;
}
const friendCall = (friendship_id: string, caller: string, callee: string, over: Row = {}): Row => (
  { id: id("call"), friendship_id, caller, callee, created_at: T0, ring_expires_at: at(1), ...over });
const request = (requester: string, recipient: string, over: Row = {}): Row => ({ id: id("treq"), kind: "practice", requester,
  recipient, language: "en", prompt_id: "practice_together", idempotency_key: randomUUID(), created_at: T0, expires_at: at(1), ...over });
const closed = (status: string): Row => ({ status, closed_at: at(0.5) });
const practiceCall = (req: Row, over: Row = {}): Row => ({ id: id("call"), kind: "practice", talk_request_id: req.id,
  caller: req.requester, callee: req.recipient, state: "accepted", created_at: T0, accepted_at: T0, planned_end_at: at(30),
  ...((over.state ?? "accepted") === "accepted" ? { accept_session_digest: DIGEST } : {}), ...over });

// An own schema that stops at 025, with three accounts and one friendship, as a running server would have it.
async function before026() {
  const db = await isolatedDatabase();
  const url = new URL(db.config.DATABASE_URL);
  url.searchParams.delete("options");
  const schema = `migration_${randomUUID().replaceAll("-", "")}`;
  const owner = new Pool({ connectionString: url.href });
  const pool = new Pool({ connectionString: url.href, options: `-c search_path=${schema}` });
  const close = async () => {
    await pool.end();
    await owner.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await owner.end();
    await db.close();
  };
  await owner.query(`CREATE SCHEMA ${schema}`);
  await pool.query("CREATE TABLE schema_migrations (filename text PRIMARY KEY)");
  const directory = new URL("../../projects/yaarian/services/backend/migrations/", import.meta.url);
  const files = (await readdir(directory)).sort();
  expect(files, "the migration must exist").toContain(MIGRATION);
  for (const file of files.filter((name) => name < MIGRATION)) {
    await pool.query(await readFile(new URL(file, directory), "utf8"));
    await insert(pool, "schema_migrations", { filename: file });
  }
  const [a, b, c] = [await account(pool), await account(pool), await account(pool)];
  const ab = await friendship(pool, a, b);
  // Polls pg_locks (no sleeps) until a backend waits for `mode` on a table of this schema.
  const waits = (table: string, mode: string) => expect.poll(async () => (await owner.query<{ mode: string }>(
    `SELECT l.mode FROM pg_locks l JOIN pg_class t ON t.oid = l.relation
     WHERE NOT l.granted AND t.relnamespace = $1::regnamespace AND t.relname = $2`, [schema, table])).rows,
  { timeout: 15_000, interval: 20 }).toContainEqual({ mode });
  return { pool, a, b, c, ab, waits, close };
}
const outcome = (work: Promise<unknown>) => work.then(() => "ok", (error: { code?: string; message: string }) => error.code ?? error.message);

// Run via bash data/run197r2.sh. Positive assertions document observed SQL behavior.
it("F-T-041-421 arbitrary account IDs and 422 attendance reference",async()=>{
 const db=await isolatedDatabase(), p=db.pool;
 try{
 const x="call me at the cafe", y="meet me by the river", z="send me a message";
 for(const who of [x,y])await insert(p,"accounts",{id:who,handle:id("test").slice(0,20),terms_version:"2026-12-16",declared_adult:true});
 const req=request(x,y); await insert(p,"talk_requests",req);
 await p.query("UPDATE talk_requests SET status='accepted',closed_at=created_at WHERE id=$1",[req.id]);
 const call=practiceCall(req); await insert(p,"calls",call);
 await insert(p,"call_kind_restrictions",{account_id:x,kind:"practice"});
 await insert(p,"call_refs",{id:z});
 for(const k of [call.id,z])await insert(p,"call_attendance",{call_id:k,account_id:y,room_sid:"RM_1",participant_sid:"PA_2",joined_at:T0});
 const rows=(await p.query(`select requester,recipient,caller,callee,r.account_id as restricted,a.account_id as attended
 from talk_requests t join calls c on c.talk_request_id=t.id join call_kind_restrictions r on r.account_id=t.requester
 join call_attendance a on a.call_id=c.id`)).rows;
 expect(rows).toEqual([{requester:x,recipient:y,caller:x,callee:y,restricted:x,attended:y}]);
 expect((await p.query("select call_id from call_attendance where call_id=$1",[z])).rows).toEqual([{call_id:z}]);
 console.log("text readback",rows,z);
 }finally{await db.close()}
},30000)
it("binding, digest, final states, replay and UUID spellings",async()=>{
 const db=await isolatedDatabase(),p=db.pool;
 try{
 const x=await account(p),y=await account(p);
 const req=request(x,y,{...closed("accepted"),idempotency_key:"00000000-0000-4000-8000-000000000000"});
 await insert(p,"talk_requests",req);
 const req2=request(x,y,closed("accepted"));
 await insert(p,"talk_requests",req2);
 const bad=request(x,y,{idempotency_key:"AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA"});
 await refused(insert(p,"talk_requests",bad),"talk_requests_key_shape");
 await refused(insert(p,"talk_requests",request(x,y,{id:"call me at the cafe"})),"talk_requests_id_shape");
 const call=practiceCall(req);await insert(p,"calls",call);
 await refused(p.query("update calls set state='ringing',accept_session_digest=null"),"calls_talk_stage_check");
 await refused(p.query("update calls set accept_session_digest=null"),"calls_talk_session_check");
 await refused(p.query("update calls set talk_request_id=null"),"calls_talk_request_kind_check");
 await refused(p.query("update calls set talk_request_id=$1",[id("treq")]),"calls_talk_request_binding_fkey");
 await refused(p.query("update talk_requests set status='declined'"),"talk_requests_guard");
 await refused(p.query("insert into talk_requests select * from talk_requests on conflict(id) do update set language='fr'"),"talk_requests_guard");
 expect((await p.query("select accept_session_digest from calls")).rows).toEqual([{accept_session_digest:DIGEST}]);
 expect((await p.query("update calls set state='ended',ended_at=$1,end_kind='hangup' returning accept_session_digest",[at(1)])).rows).toEqual([{accept_session_digest:null}]);
 await refused(insert(p,"calls",practiceCall(req)),"calls_talk_request_id_key");
 await p.query("update calls set talk_request_id=$1",[req2.id]);
 await insert(p,"calls",practiceCall(req));
 expect((await p.query("select count(*) from calls")).rows[0].count).toBe("2");
 console.log("rebinding permits sequential reuse; numeric UUID accepted")
 }finally{await db.close()}
},30000)
it("025 long legacy id failure rolls back",async()=>{
 const s=await before026();
 try{
 const legacy=Array.from({length:84},()=>randomUUID().replaceAll("-","")).join("");
 await insert(s.pool,"calls",friendCall(s.ab,s.a,s.b,{id:legacy}));
 expect(await outcome(migrate(s.pool))).toBe("54000");
 expect((await s.pool.query("select to_regclass('talk_requests') t")).rows[0].t).toBeNull();
 }finally{await s.close()}
},60000);
it("100k upgrade and replay",async()=>{
 const s=await before026(),p=s.pool;
 try{
 await p.query(`insert into calls(id,caller,callee,friendship_id,state,created_at,ring_expires_at)
 select 'call_'||md5(i::text),$1,$2,$3,'ended',now(),now() from generate_series(1,100000) i`,[s.a,s.b,s.ab]);
 const snap=async()=> (await p.query("select pg_relation_filenode('calls') node,pg_relation_size('calls') bytes")).rows[0];
 const old=await snap(),t=Date.now();await migrate(p);const ms=Date.now()-t,after=await snap();
 expect(old.node).not.toBe(after.node);
 expect((await p.query("select count(*) from calls where kind='friend' and ended_at is null and end_kind is null and state='ended'")).rows[0].count).toBe("100000");
 const t2=Date.now();await migrate(p);const replay=Date.now()-t2;expect(await snap()).toEqual(after);
 console.log({old,after,ms,replay});
 }finally{await s.close()}
},120000)
async function checkCatalog(pool:any){
    const columns = await pool.query<{ table_name: string; column_name: string; not_null: boolean }>(
      `SELECT table_name, column_name, is_nullable = 'NO' AS not_null
       FROM information_schema.columns
       WHERE table_schema = current_schema()
         AND (table_name IN ('talk_requests', 'call_kind_switches', 'call_kind_restrictions', 'call_attendance')
           OR (table_name = 'calls' AND column_name IN (
             'kind', 'talk_request_id', 'talk_request_expected_status', 'planned_end_at', 'ended_at', 'end_kind')))
       ORDER BY table_name, column_name`);
    expect(columns.rows).toEqual([
      { table_name: "call_attendance", column_name: "account_id", not_null: true },
      { table_name: "call_attendance", column_name: "call_id", not_null: true },
      { table_name: "call_attendance", column_name: "joined_at", not_null: true },
      { table_name: "call_attendance", column_name: "left_at", not_null: false },
      { table_name: "call_attendance", column_name: "left_source", not_null: false },
      { table_name: "call_attendance", column_name: "participant_sid", not_null: true },
      { table_name: "call_attendance", column_name: "room_sid", not_null: true },
      { table_name: "call_kind_restrictions", column_name: "account_id", not_null: true },
      { table_name: "call_kind_restrictions", column_name: "kind", not_null: true },
      { table_name: "call_kind_restrictions", column_name: "restricted_until", not_null: false },
      { table_name: "call_kind_switches", column_name: "enabled", not_null: true },
      { table_name: "call_kind_switches", column_name: "kind", not_null: true },
      { table_name: "call_kind_switches", column_name: "updated_at", not_null: true },
      { table_name: "calls", column_name: "end_kind", not_null: false },
      { table_name: "calls", column_name: "ended_at", not_null: false },
      { table_name: "calls", column_name: "kind", not_null: true },
      { table_name: "calls", column_name: "planned_end_at", not_null: false },
      { table_name: "calls", column_name: "talk_request_expected_status", not_null: false },
      { table_name: "calls", column_name: "talk_request_id", not_null: false },
      { table_name: "talk_requests", column_name: "closed_at", not_null: false },
      { table_name: "talk_requests", column_name: "created_at", not_null: true },
      { table_name: "talk_requests", column_name: "expires_at", not_null: true },
      { table_name: "talk_requests", column_name: "id", not_null: true },
      { table_name: "talk_requests", column_name: "idempotency_key", not_null: true },
      { table_name: "talk_requests", column_name: "kind", not_null: true },
      { table_name: "talk_requests", column_name: "language", not_null: true },
      { table_name: "talk_requests", column_name: "prompt_id", not_null: true },
      { table_name: "talk_requests", column_name: "recipient", not_null: true },
      { table_name: "talk_requests", column_name: "requester", not_null: true },
      { table_name: "talk_requests", column_name: "status", not_null: true },
    ]);

    const indexes = await pool.query<{ table_name: string; index_name: string; cols: string[]; predicate: string | null }>(
      `SELECT t.relname AS table_name, ic.relname AS index_name,
         ARRAY(
           SELECT pg_get_indexdef(i.indexrelid, k, true)
           FROM generate_series(1, i.indnkeyatts) AS k
         ) AS cols,
         pg_get_expr(i.indpred, i.indrelid) AS predicate
       FROM pg_index i
       JOIN pg_class t ON t.oid = i.indrelid
       JOIN pg_class ic ON ic.oid = i.indexrelid
       WHERE t.relnamespace = current_schema()::regnamespace
         AND (t.relname IN ('talk_requests', 'call_kind_switches', 'call_kind_restrictions', 'call_attendance')
           OR (t.relname = 'calls' AND ic.relname IN ('calls_talk_request_id_key', 'calls_id_kind_key')))
       ORDER BY t.relname, ic.relname`);
    expect(indexes.rows).toEqual([
      { table_name: "call_attendance", index_name: "call_attendance_by_account", cols: ["account_id", "joined_at"], predicate: null },
      { table_name: "call_attendance", index_name: "call_attendance_open", cols: ["call_id"], predicate: "(left_at IS NULL)" },
      { table_name: "call_attendance", index_name: "call_attendance_pkey", cols: ["call_id", "participant_sid"], predicate: null },
      { table_name: "call_kind_restrictions", index_name: "call_kind_restrictions_pkey", cols: ["account_id", "kind"], predicate: null },
      { table_name: "call_kind_switches", index_name: "call_kind_switches_pkey", cols: ["kind"], predicate: null },
      { table_name: "calls", index_name: "calls_id_kind_key", cols: ["id", "kind"], predicate: null },
      { table_name: "calls", index_name: "calls_talk_request_id_key", cols: ["talk_request_id"], predicate: null },
      { table_name: "talk_requests", index_name: "pending_talk_request_pair", cols: ["LEAST(requester, recipient)", "GREATEST(requester, recipient)"], predicate: "(status = 'pending'::text)" },
      { table_name: "talk_requests", index_name: "talk_requests_call_binding_key", cols: ["id", "kind", "requester", "recipient", "status"], predicate: null },
      { table_name: "talk_requests", index_name: "talk_requests_expiry", cols: ["expires_at"], predicate: "(status = 'pending'::text)" },
      { table_name: "talk_requests", index_name: "talk_requests_pkey", cols: ["id"], predicate: null },
      { table_name: "talk_requests", index_name: "talk_requests_requester_key_key", cols: ["requester", "idempotency_key"], predicate: null },
    ]);
}
it("F-T-041-346 detects catalog changes in isolation",async()=>{
 const db=await isolatedDatabase(),p=await db.pool.connect();
 try{
 await checkCatalog(p);
 const changes=[];
 for(const [table,cols] of Object.entries({talk_requests:"kind requester recipient prompt_id status idempotency_key created_at expires_at",call_kind_switches:"enabled updated_at",call_attendance:"account_id room_sid joined_at",calls:"kind"})){
 for(const col of cols.split(" "))changes.push("ALTER TABLE "+table+" ALTER COLUMN "+col+" DROP NOT NULL")
 }
 for(const idx of ["talk_requests_expiry","call_attendance_by_account","call_attendance_open"]) changes.push("ALTER INDEX "+idx+" RENAME TO scratch_index")
 for(const ddl of changes){
 await p.query("BEGIN");
 try{await p.query(ddl);await expect(checkCatalog(p),ddl).rejects.toMatchObject({name:"AssertionError"})}
 finally{await p.query("ROLLBACK")}
 }
 console.log("catalog changes detected",changes.length)
 }finally{p.release();await db.close()}
},30000)
