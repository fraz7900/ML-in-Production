// Old tasks 2, 6 and D: random worlds. A rule written by me from section 2 and 3 of the design (in JavaScript, from the raw rows) says which chats
// may go. Compared with it: what one or two loops really erase, what `check` and `dry-run` count before and after, and that no other chat loses a message.
import { db } from "./base.mts";
import { createEraseLoop } from "../../projects/yaarian/services/backend/src/safety/erase/loop.ts";
import { runEraseCommand } from "../../projects/yaarian/services/backend/src/safety/erase/main.ts";
const p = await db("sstay");
const q = async (sql: string, a?: unknown[]) => (await p.query(sql, a)).rows;
let seed = 11; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648; const int = (n: number) => Math.floor(rnd() * n);
const H = 3600_000; const problems: string[] = []; const seen = { erased: 0, stayed: 0, waits: 0, barredOnly: 0, askedOnly: 0, closedOnly: 0, words: new Set<string>() };
const hoursOf = [null, null, null, 1, 30, 47.9, 48.1, 49, 55, 61, 71, 90];
const stop = Date.now() + 45_000; let round = 0;
for (; round < 300 && Date.now() < stop; round++) {
  await q("DELETE FROM messages; DELETE FROM consent_owners; DELETE FROM pair_notice; DELETE FROM friendships; DELETE FROM account_erasures; DELETE FROM accounts");
  await q("INSERT INTO accounts(id,handle,terms_version,declared_adult) SELECT 'p'||n,'name'||n,now(),true FROM generate_series(10,29)n");
  await q("ALTER TABLE accounts DISABLE TRIGGER accounts_set_barred_at");
  for (let i = 10; i < 30; i++) {
    const kind = int(6); const h = hoursOf[3 + int(9)]!;
    if (kind === 1) await q("UPDATE accounts SET status='closed',line_id=gen_random_uuid(),closed_at=clock_timestamp()-$2*interval '1 hour' WHERE id=$1", ["p" + i, h]);
    if (kind === 2) await q("UPDATE accounts SET status='suspended',suspended_until=clock_timestamp()+$3*interval '1 hour',barred_at=clock_timestamp()-$2*interval '1 hour' WHERE id=$1", ["p" + i, h, int(2) ? 5 : -5]);
    if (kind === 3) await q("UPDATE accounts SET status='banned',barred_at=clock_timestamp()-$2*interval '1 hour' WHERE id=$1", ["p" + i, h]);
    // Asked while barred: the account is not closed, only account_erasures says it.
    if (kind === 3 && int(2)) await q("INSERT INTO account_erasures SELECT $1,t,t+interval '30 days','h'||$1,t+interval '24 hours' FROM (SELECT clock_timestamp()-$2*interval '1 hour' AS t) x", ["p" + i, hoursOf[3 + int(9)]]);
  }
  await q("ALTER TABLE accounts ENABLE TRIGGER accounts_set_barred_at");
  const pairs = new Set<string>();
  while (pairs.size < 24) { const a = 10 + int(20), b = 10 + int(20); if (a < b) pairs.add(`p${a}|p${b}`); }
  for (const pair of pairs) {
    const [a, b] = pair.split("|"); const h = hoursOf[int(12)];
    await q("INSERT INTO friendships(id,account_a,account_b,since,removed_at,opener_asked_by,opener_prompt_id) VALUES($1,$2,$3,'2020-01-01',CASE WHEN $4::float IS NULL THEN NULL ELSE clock_timestamp()-$4::float*interval '1 hour' END,NULL,NULL)", [pair, a, b, h]);
    await q("INSERT INTO messages SELECT $1||g,$1,$2,'x',now()-interval '80 hours' FROM generate_series(1,$3::int)g", [pair, a, int(4)]);
  }
  const lineHours = [25, 30, 47, 48, 50, 60, 71.9, 72.5, 23, 100][int(10)]!;
  await q("UPDATE erase_line SET line=clock_timestamp()-$1*interval '1 hour'", [lineHours]);
  // My own rule, from the raw rows.
  const now = Number((await q("SELECT extract(epoch FROM clock_timestamp())*1000 AS n"))[0].n);
  const accounts = new Map((await q("SELECT a.id, a.closed_at, a.barred_at, e.asked_at FROM accounts a LEFT JOIN account_erasures e ON e.account_id=a.id")).map((r: any) => [r.id, r]));
  const rows = await q("SELECT f.id,f.account_a,f.account_b,f.removed_at,(SELECT count(*)::int FROM messages m WHERE m.friendship_id=f.id) AS m FROM friendships f");
  const waits = lineHours < 24 || lineHours - 48 > 24; const line = waits ? now - lineHours * H : Math.max(now - lineHours * H, now - 48 * H);
  const ends = (r: any) => { const t = [r.removed_at, ...[r.account_a, r.account_b].flatMap((x: string) => [accounts.get(x).closed_at, accounts.get(x).asked_at])].filter(Boolean).map((d: any) => +d); return t.length ? Math.min(...t) : undefined; };
  const dueNow = (l: number) => rows.filter((r: any) => { const e = ends(r); return e !== undefined && e < l && e <= now - 48 * H; }).map((r: any) => r.id).sort();
  const late = rows.filter((r: any) => { const e = ends(r); return e !== undefined && e < now - 60 * H; }).length;
  const expect = waits ? [] : dueNow(line);
  const before: string[] = []; const code = await runEraseCommand(p, ["check"], (s) => before.push(s)); await runEraseCommand(p, ["dry-run"], (s) => before.push(s));
  const countBefore = dueNow(now - lineHours * H);
  const messagesBefore = rows.filter((r: any) => countBefore.includes(r.id)).reduce((s: number, r: any) => s + r.m, 0);
  const oldHash = [...accounts.values()].filter((a: any) => a.asked_at && now - +a.asked_at > 25 * H).length;
  if (!before[0]!.includes(` due=${countBefore.length} late=${late} old_hashes=${oldHash} waiting_for_clock=${waits} `)) problems.push(`check ${before[0]} expected ${countBefore.length}/${late}/${oldHash}/${waits}`);
  if (before[1] !== `due_chats=${countBefore.length} due_messages=${messagesBefore}`) problems.push(`dry-run ${before[1]} expected ${countBefore.length}/${messagesBefore}`);
  if (code !== (late || oldHash ? 1 : 0)) problems.push(`exit ${code}`);
  const words: string[] = []; const make = () => createEraseLoop({ pool: p, mode: "chats", warn: (w) => { words.push(w); seen.words.add(w); }, candidateLimit: 1 + int(30) });
  const loops = int(2) ? [make()] : [make(), make()];
  await Promise.all(loops.map((l) => l.tick())); for (let i = 0; i < 24; i++) await loops[0]!.tick();
  const after = await q("SELECT f.id,f.chat_erased_at,(SELECT count(*)::int FROM messages m WHERE m.friendship_id=f.id) AS m FROM friendships f");
  const gone = after.filter((r: any) => r.chat_erased_at).map((r: any) => r.id).sort();
  if (JSON.stringify(gone) !== JSON.stringify(expect)) problems.push(`round ${round} line ${lineHours}: erased ${gone} expected ${expect}`);
  for (const r of after) { const was = rows.find((x: any) => x.id === r.id)!.m; if (r.chat_erased_at ? r.m !== 0 : r.m !== was) problems.push(`messages of ${r.id}: ${was} -> ${r.m}`); }
  if (words.includes("erase_failed") && loops.length === 1) problems.push("erase_failed said");
  if (waits !== words.includes("erase_waits_for_clock")) problems.push("clock word");
  if ((late > 0) !== words.includes("erase_late")) problems.push(`late word ${late} ${words}`);
  if (await runEraseCommand(p, ["dry-run"], (s) => { if (!waits && s !== "due_chats=0 due_messages=0") problems.push("after: " + s); }) !== 0) problems.push("dry-run exit");
  seen.erased += gone.length; seen.stayed += after.length - gone.length; if (waits) seen.waits++;
  for (const r of rows) { const o = [r.account_a, r.account_b].map((x: string) => accounts.get(x)); if (!r.removed_at && ends(r) === undefined && o.some((x: any) => x.barred_at)) seen.barredOnly++; if (!r.removed_at && !o.some((x: any) => x.closed_at) && o.some((x: any) => x.asked_at) && gone.includes(r.id)) seen.askedOnly++; if (!r.removed_at && o.some((x: any) => x.closed_at) && gone.includes(r.id)) seen.closedOnly++; }
}
console.log({ worlds: round, ...seen, words: [...seen.words], problems: problems.length }); console.log(problems.slice(0, 8).join("\n"));
await p.end();
