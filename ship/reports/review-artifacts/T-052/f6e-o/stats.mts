// Can the DELETE of 500 messages miss its 1 s limit because the planner knows the tables badly? The real step, in several states of the statistics.
import { db } from "./base.mts";
import { traced } from "./kit.mts";
import { eraseChatStep } from "../../projects/yaarian/services/backend/src/safety/erase/chat-step.ts";
const p = await db("sstats");
const q = async (sql: string, a?: unknown[]) => (await p.query(sql, a)).rows;
console.log(await q("SELECT indexdef FROM pg_indexes WHERE schemaname='sstats' AND tablename='messages'"));
console.log("keys that point at messages", await q("SELECT conrelid::regclass::text AS t, conname FROM pg_constraint WHERE confrelid='sstats.messages'::regclass"));
await q("ALTER TABLE messages SET (autovacuum_enabled=false); ALTER TABLE friendships SET (autovacuum_enabled=false); ALTER TABLE accounts SET (autovacuum_enabled=false)");
const fill = async (accounts: number, pairs: number, perPair: number, big: number) => {
  await q(`INSERT INTO accounts(id,handle,terms_version,declared_adult) SELECT n::text,'name'||n,now(),true FROM generate_series(1,${accounts})n`);
  await q(`INSERT INTO friendships(id,account_a,account_b,since,removed_at) SELECT 'f'||n,'1',(n+1)::text,'2020-01-01',CASE WHEN n<=20 THEN now()-interval '55h' END FROM generate_series(1,${pairs})n`);
  await q(`INSERT INTO messages SELECT f.id||'-'||g,f.id,'1','some text of a usual length, some words more',now()-g*interval '1 minute' FROM friendships f, generate_series(1,CASE WHEN f.id='f1' THEN ${big} ELSE ${perPair} END)g`);
};
const wipe = async () => q("TRUNCATE messages, friendships, accounts CASCADE; UPDATE erase_line SET line=clock_timestamp()-interval '48 hours'");
const states: Array<[string, () => Promise<void>]> = [
  ["never analyzed", async () => { await fill(2100, 2000, 100, 20_000); }],
  ["analyzed while empty", async () => { await q("VACUUM ANALYZE messages"); await q("VACUUM ANALYZE friendships"); await q("VACUUM ANALYZE accounts"); await fill(2100, 2000, 100, 20_000); }],
  ["analyzed with ten rows, then filled", async () => { await fill(11, 10, 1, 1); for (const t of ["messages", "friendships", "accounts"]) await q(`VACUUM ANALYZE ${t}`); await q("DELETE FROM messages; DELETE FROM consent_owners; DELETE FROM pair_notice; DELETE FROM friendships; DELETE FROM accounts"); await fill(2100, 2000, 100, 20_000); }],
  ["analyzed after filling", async () => { await fill(2100, 2000, 100, 20_000); for (const t of ["messages", "friendships", "accounts"]) await q(`ANALYZE ${t}`); }],
];
for (const [name, make] of states) {
  await wipe(); await make();
  const all = (await q("SELECT count(*)::int AS c FROM messages"))[0].c;
  const times: number[] = []; let failed = "";
  for (let i = 0; i < 8; i++) { const t = performance.now(); try { await eraseChatStep(p, "f1"); } catch (e: any) { failed += e.code + " "; } times.push(Math.round(performance.now() - t)); }
  console.log(name, { messages: all, ms: times, failed });
  if (Math.max(...times) > 300) {
    let sql = "", args: any; const { pool } = traced(p, (s, c, run) => { if (s.includes("DELETE FROM messages m")) sql = s; return undefined; });
    await eraseChatStep(pool, "f1").catch(() => undefined);
    const c = await p.connect(); await c.query("BEGIN"); await c.query("SET LOCAL statement_timeout=0");
    console.log((await c.query("EXPLAIN (ANALYZE, BUFFERS) " + sql, ["f1", 500])).rows.map((r: any) => r["QUERY PLAN"]).join("\n")); await c.query("ROLLBACK"); c.release();
  }
}
await p.end();
