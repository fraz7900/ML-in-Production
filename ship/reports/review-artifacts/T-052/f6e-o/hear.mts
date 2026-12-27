// Task 3 of the older brief: can erasing stand still unheard? Every way of failing, for minutes of the loop's own clock; words in the real logger, and `check`.
import { db } from "./base.mts";
import { createEraseLoop } from "../../projects/yaarian/services/backend/src/safety/erase/loop.ts";
import { runEraseCommand } from "../../projects/yaarian/services/backend/src/safety/erase/main.ts";
import { createLogging } from "../../projects/yaarian/services/backend/src/logging.ts";
const p = await db("shear");
const q = async (sql: string) => (await p.query(sql)).rows;
await q(`INSERT INTO accounts(id,handle,terms_version,declared_adult) SELECT n::text,'name'||n,now(),true FROM generate_series(1,41)n;
 INSERT INTO friendships(id,account_a,account_b,since,removed_at) SELECT 'f'||n,'1',(n+1)::text,now()-interval '90h',now()-interval '61h' FROM generate_series(1,40)n;
 INSERT INTO messages SELECT 'm'||n,'f'||n,'1','some text',now()-interval '70h' FROM generate_series(1,40)n`);
const reset = () => q("UPDATE erase_line SET line=clock_timestamp()-interval '48 hours'");
const err = () => { throw Object.assign(new Error("canceling statement due to statement timeout"), { code: "57014" }); };
type Fail = (sql: string) => boolean;
const cases: Record<string, { fail: Fail; before?: () => Promise<unknown>; slow?: boolean }> = {
  "list always fails": { fail: (s) => s.includes("ORDER BY") && s.includes("chat_erased_at IS NULL") && !s.includes("victim") },
  "late question always fails": { fail: (s) => s.includes("LIMIT 1") },
  "every step fails": { fail: (s) => s.includes("victim") },
  "line fails": { fail: (s) => s.includes("judged") },
  "database away": { fail: () => true },
  "line waits for the clock": { fail: () => false, before: () => q("UPDATE erase_line SET line=clock_timestamp()-interval '75 hours'") },
  "list takes the whole budget": { fail: () => false, slow: true },
};
for (const [name, c] of Object.entries(cases)) {
  await reset(); await c.before?.();
  let t = 0; const log: string[] = []; const logger = createLogging((s: string) => log.push(s));
  const guard = (sql: any) => { const s = typeof sql === "string" ? sql : sql.text; if (c.slow && s.includes("to_char")) t += 11_000; if (c.fail(s)) err(); };
  const pool: any = { query: async (...a: any[]) => { guard(a[0]); return (p.query as any)(...a); },
    async connect() { if (name === "database away") throw Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }); const k = await p.connect();
      return { release: (e: any) => k.release(e), query: async (...a: any[]) => { guard(a[0]); return (k.query as any)(...a); } }; } };
  const loop = createEraseLoop({ pool, mode: "chats", now: () => t, pause: async () => undefined, warn: (w: any) => logger.warnNotice(w) });
  for (let i = 0; i < 5; i++) { await loop.tick(); t += 60_000; }
  await loop.close();
  const said: Record<string, number> = {}; for (const l of log) said[JSON.parse(l).error] = (said[JSON.parse(l).error] ?? 0) + 1;
  let line = ""; const exit = await runEraseCommand(p as any, ["check"], (l) => { line = l; });
  console.log(name, "| 5 minutes, said:", said, "| check exit", exit, line.replace(/.*would/, "would"), "| erased", (await q("SELECT count(chat_erased_at)::int c FROM friendships"))[0].c);
}
await p.end();
