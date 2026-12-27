// Task B: random queues on the real loop, the real SQL and the real step. Pairs fail (a lock-free refusal by a trigger), share one moment or
// not, have none or many messages; pairs come in and go out during the trip; page size and time of a round are random.
// Claim tested: every pair that is due is tried within one trip around, and a healthy one is erased then.
import { db } from "./base.mts";
import { createEraseLoop } from "../../projects/yaarian/services/backend/src/safety/erase/loop.ts";
const p = await db("striptwo");
const q = async (sql: string, a?: unknown[]) => (await p.query(sql, a)).rows;
let seed = Number(process.argv[2] ?? 7); const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648; const int = (n: number) => Math.floor(rnd() * n);
await q(`INSERT INTO accounts(id,handle,terms_version,declared_adult) SELECT n::text,'name'||n,now(),true FROM generate_series(1,400)n;
 CREATE TABLE broken(id text PRIMARY KEY);
 CREATE FUNCTION refuse() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN IF EXISTS(SELECT 1 FROM broken b WHERE b.id=NEW.id) THEN RAISE EXCEPTION 'failed'; END IF; RETURN NEW; END$$;
 CREATE TRIGGER refuse BEFORE UPDATE OF chat_erased_at ON friendships FOR EACH ROW EXECUTE FUNCTION refuse()`);
const problems: string[] = []; let worst = 0, triesAll = 0; const stop = Date.now() + 45_000; let round = 0;
for (; round < 34 && Date.now() < stop; round++) {
  await q("TRUNCATE broken; DELETE FROM messages; DELETE FROM consent_owners; DELETE FROM pair_notice; DELETE FROM friendships; UPDATE erase_line SET line=clock_timestamp()-interval '48 hours'");
  const n = 2 + int(14); const page = 1 + int(6); const perRound = 1 + int(4); let next = 0; const partner = [...Array(395).keys()].map((x) => x + 2);
  const add = async (hours: number, failing: boolean, messages: number) => {
    const id = String.fromCharCode(97 + int(26)) + (int(2) ? "Z" : "_") + String(next++).padStart(2, "0");
    await q("INSERT INTO friendships(id,account_a,account_b,since,removed_at) VALUES($1,'1',$2,'2020-01-01',date_trunc('hour',clock_timestamp())-$3*interval '1 hour')", [id, String(partner.pop()), hours]);
    if (failing) await q("INSERT INTO broken VALUES($1)", [id]);
    sizes[id] = messages; if (messages) await q("INSERT INTO messages SELECT $1||'-'||g,$1,'1','x',now() FROM generate_series(1,$2::int)g", [id, messages]);
    return id;
  };
  const sizes: Record<string, number> = {}; const due = new Map<string, boolean>();
  for (let i = 0; i < n; i++) { const f = rnd() < 0.6; due.set(await add(50 + int(4), f, rnd() < 0.2 ? 501 + int(700) : int(2)), f); }
  // Time is counted in finished steps: a round ends after `perRound` of them, also in the middle of a pair with many messages.
  let time = 0, ticks = 0; const tried = new Set<string>(); let last = ""; const trace: string[] = [];
  const pool: any = { query: (a: any, b: any) => p.query(a, b), async connect() {
    const inner: any = await p.connect();
    return { release: (e: any) => inner.release(e), async query(sql: string, args: any) {
      if (sql.includes("DELETE FROM messages m")) { tried.add(args[0]); last = args[0]; trace.push(ticks + ":" + args[0]); time += 1; triesAll++; }
      return inner.query(sql, args).catch((e: any) => { trace.push("  " + (e.code ?? e.message)); throw e; });
    } };
  } };
  const loop = createEraseLoop({ pool, mode: "chats", warn: (w) => { if (w !== "erase_late") trace.push(w); }, pause: async () => undefined, now: () => time, budgetMs: perRound, candidateLimit: page });
  const start = new Set(due.keys());
  // Upper bound of one trip: all steps that the pairs need (4 at most for 1200 messages), pairs that come in included, one page end per round.
  const steps = () => [...due.keys()].length * 4;
  const bound = Math.ceil(steps() / Math.min(perRound, page)) + 4;
  while (ticks < bound) {
    await loop.tick(); ticks++; time += 100;
    if (ticks < 4 && rnd() < 0.3) { const f = rnd() < 0.5; due.set(await add(49 + int(6), f, 0), f); }
    if (ticks < 4 && rnd() < 0.15) { const id = [...due.keys()][int(due.size)]!; await q("DELETE FROM messages WHERE friendship_id=$1", [id]); await q("DELETE FROM consent_owners WHERE friendship_id=$1", [id]); await q("DELETE FROM pair_notice WHERE friendship_id=$1", [id]); await q("DELETE FROM friendships WHERE id=$1", [id]); due.delete(id); start.delete(id); }
    if ([...due.keys()].every((id) => tried.has(id))) { const left = await q("SELECT count(*)::int AS c FROM friendships f WHERE chat_erased_at IS NULL AND NOT EXISTS(SELECT 1 FROM broken b WHERE b.id=f.id)"); if (left[0].c === 0) break; }
  }
  if (round === 30 || round === 33) console.log(JSON.stringify({ round, ticks, bound, page, perRound, due: [...due], sizes, trace })); worst = Math.max(worst, ticks / bound);
  const missed = [...due.keys()].filter((id) => !tried.has(id));
  const left = await q("SELECT id FROM friendships f WHERE chat_erased_at IS NULL AND NOT EXISTS(SELECT 1 FROM broken b WHERE b.id=f.id)");
  const wrongly = await q("SELECT id FROM friendships f WHERE chat_erased_at IS NOT NULL AND (EXISTS(SELECT 1 FROM broken b WHERE b.id=f.id) OR EXISTS(SELECT 1 FROM messages m WHERE m.friendship_id=f.id))");
  if (missed.length || left.length || wrongly.length) problems.push(JSON.stringify({ round, n, page, perRound, ticks, bound, missed, left, wrongly, due: [...due], trace }));
  await loop.close();
}
console.log({ rounds: round, tries: triesAll, worstShareOfBound: Number(worst.toFixed(2)), problems: problems.length }); console.log(problems.slice(0, 5).join("\n"));
await p.end();
