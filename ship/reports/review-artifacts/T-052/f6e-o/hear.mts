// Task 3 of the older brief: can erasing stand still unheard? Every way of failing, for minutes of the loop's own clock; words in the real logger, and `check`.
import { db } from "./base.mts";
import { createEraseLoop } from "../../projects/yaarian/services/backend/src/safety/erase/loop.ts";
import { runEraseCommand } from "../../projects/yaarian/services/backend/src/safety/erase/main.ts";
import { createLogging } from "../../projects/yaarian/services/backend/src/logging.ts";
// Every case has its own schema with 40 chats that ended 59 h 56.5 min ago; each simulated minute makes them one minute older, so they are late (60 h) from minute 4 on.
const MINUTES = 8, LATE_FROM = 4, CHATS = 40;
const err = () => { throw Object.assign(new Error("canceling statement due to statement timeout"), { code: "57014" }); };
type Fail = (sql: string) => boolean;
// every: the word said in each minute; late: is erase_late said from minute 4 on; erased: chats erased at the end; tried: were steps tried.
interface Case { fail: Fail; every?: string; late: boolean; erased: number; tried: boolean; lineHours?: number; slow?: boolean }
const cases: Record<string, Case> = {
  "list always fails": { fail: (s) => s.includes("ORDER BY") && s.includes("chat_erased_at IS NULL") && !s.includes("victim"), every: "erase_failed", late: true, erased: 0, tried: false },
  "late question always fails": { fail: (s) => s.includes("LIMIT 1"), every: "erase_failed", late: false, erased: CHATS, tried: true },
  "every step fails": { fail: (s) => s.includes("victim"), every: "erase_failed", late: true, erased: 0, tried: true },
  "line fails": { fail: (s) => s.includes("judged"), every: "erase_failed", late: false, erased: 0, tried: false },
  "database away": { fail: () => true, every: "erase_failed", late: false, erased: 0, tried: false },
  "line waits for the clock": { fail: () => false, every: "erase_waits_for_clock", late: true, erased: 0, tried: false, lineHours: 75 },
  "list takes the whole budget": { fail: () => false, late: true, erased: 0, tried: false, slow: true },
  "control: nothing fails": { fail: () => false, late: false, erased: CHATS, tried: true },
};
const pools: any[] = [];
for (const [i, c] of Object.values(cases).entries()) {
  const p = await db("shear" + i); pools.push(p);
  await p.query(`INSERT INTO accounts(id,handle,terms_version,declared_adult) SELECT n::text,'name'||n,now(),true FROM generate_series(1,${CHATS + 1})n;
   INSERT INTO friendships(id,account_a,account_b,since,removed_at) SELECT 'f'||n,'1',(n+1)::text,now()-interval '90h',now()-interval '59 hours 56 minutes 30 seconds' FROM generate_series(1,${CHATS})n;
   INSERT INTO messages SELECT 'm'||n,'f'||n,'1','some text',now()-interval '70h' FROM generate_series(1,${CHATS})n;
   UPDATE erase_line SET line=clock_timestamp()-interval '${c.lineHours ?? 48} hours'`);
}
const results = await Promise.all(Object.entries(cases).map(async ([name, c], n) => {
  const p = pools[n]; const q = async (sql: string) => (await p.query(sql)).rows; let minute = 0, steps = 0;
  const loopSaid: string[][] = Array.from({ length: MINUTES }, () => []); const exits: number[] = [];
  let t = 0; const log: string[] = []; const logger = createLogging((s: string) => log.push(s));
  const guard = (sql: any) => { const s = typeof sql === "string" ? sql : sql.text; if (s.includes("victim")) steps++; if (c.slow && s.includes("to_char")) t += 10_000; if (c.fail(s)) err(); };
  const pool: any = { query: async (...a: any[]) => { guard(a[0]); return (p.query as any)(...a); },
    async connect() { if (name === "database away") throw Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }); const k = await p.connect();
      return { release: (e: any) => k.release(e), query: async (...a: any[]) => { guard(a[0]); return (k.query as any)(...a); } }; } };
  const loop = createEraseLoop({ pool, mode: "chats", now: () => t, pause: async () => undefined, warn: (w: any) => { loopSaid[minute]!.push(w); logger.warnNotice(w); } });
  let line = "";
  for (; minute < MINUTES; minute++) {
    t = minute * 60_000; await loop.tick();
    exits.push(await runEraseCommand(p, ["check"], (l) => { line = l; }));
    await q("UPDATE friendships SET removed_at=removed_at-interval '1 minute'");
  }
  await loop.close();
  const erased = (await q("SELECT count(chat_erased_at)::int c FROM friendships"))[0].c;
  const inLog = [...new Set(log.map((l) => JSON.parse(l).error as string))].sort();
  const wantSaid = loopSaid.map((_, m) => [...(c.every ? [c.every] : []), ...(c.late && m >= LATE_FROM ? ["erase_late"] : [])].sort());
  const wantExits = exits.map((_, m) => c.erased === 0 && m >= LATE_FROM ? 1 : 0);
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const wrong = [
    !same(loopSaid.map((w) => [...w].sort()), wantSaid) && "words", !same(exits, wantExits) && "check exits",
    !same(inLog, [...new Set(wantSaid.flat())].sort()) && "real log", erased !== c.erased && "erased", steps > 0 !== c.tried && "steps",
  ].filter(Boolean);
  return { name, wrong, text: `${wrong.length ? "WRONG " + wrong.join(", ") : "ok"} | ${name}\n   words by minute ${JSON.stringify(loopSaid)}\n   real log ${inLog} | check exits ${exits} | steps tried ${steps} | erased ${erased} of ${CHATS}\n   last check: ${line.replace(/.*would/, "would")}` };
}));
for (const r of results) console.log(r.text);
await Promise.all(pools.map((p) => p.end()));
process.exitCode = results.some((r) => r.wrong.length) ? 1 : 0;
