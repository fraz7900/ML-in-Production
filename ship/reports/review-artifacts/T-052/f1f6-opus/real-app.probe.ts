// T-052 F6 review (opus): the real app with its own minute (65 s, both modes side by side), its close in the middle of a big
// chat, and the commands without the row of the line. Waits for one real minute on purpose.
import { buildApp } from "../../projects/yaarian/services/backend/src/app.js";
import { idleMedia } from "../../projects/yaarian/services/backend/src/pair-lock-harness.js";
import { eraseChatStep } from "../../projects/yaarian/services/backend/src/safety/erase/chat-step.js";
import { advanceLine, goOnLine } from "../../projects/yaarian/services/backend/src/safety/erase/line.js";
import { runEraseCommand } from "../../projects/yaarian/services/backend/src/safety/erase/main.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

type Suite = Awaited<ReturnType<typeof isolatedDatabase>>;
async function fill(suite: Suite, pairs: number, messages: number) {
  await suite.pool.query(`INSERT INTO accounts (id, handle, terms_version, declared_adult, status)
    SELECT 'acct_' || lpad(g::text, 24, '0'), 'n_' || g, '2026-01-01', true, 'active' FROM generate_series(1, $1::int) g`, [pairs + 1]);
  await suite.pool.query(`INSERT INTO friendships (id, account_a, account_b, since, removed_at) SELECT 'fshp_' || a,
    'acct_' || lpad(a::text, 24, '0'), 'acct_' || lpad((a + 1)::text, 24, '0'), now() - interval '900 hours', now() - interval '51 hours'
    FROM generate_series(1, $1::int) a`, [pairs]);
  await suite.pool.query(`INSERT INTO messages SELECT 'msg_' || f.id || '_' || g, f.id, f.account_a, 't', now() - interval '800 hours'
    FROM friendships f, generate_series(1, $1::int) g`, [messages]);
}

it("off moves the line and erases nothing; chats erases; a close in the middle of a big chat is quick and clean", async () => {
  const run = async (mode: "off" | "chats") => {
    const suite = await isolatedDatabase();
    const lines: string[] = [];
    await fill(suite, 2, 30_000);
    const before = (await suite.pool.query<{ line: Date }>("SELECT line FROM erase_line")).rows[0]!.line;
    const app = buildApp({ config: { ...suite.config, ERASING: mode } as never, pool: suite.pool, redisPrefix: suite.redisPrefix,
      media: idleMedia, maintenance: true, log: (text: string) => { lines.push(text); } } as never);
    await app.ready();
    await new Promise((resolve) => setTimeout(resolve, 60_700));
    const at = performance.now();
    await app.close();
    const closed = Math.round(performance.now() - at);
    const left = (await suite.pool.query<{ n: number }>("SELECT count(*)::int AS n FROM messages")).rows[0]!.n;
    const after = (await suite.pool.query<{ line: Date }>("SELECT line FROM erase_line")).rows[0]!.line;
    await new Promise((resolve) => setTimeout(resolve, 300));
    const still = (await suite.pool.query<{ n: number }>("SELECT count(*)::int AS n FROM messages")).rows[0]!.n;
    await suite.close();
    console.log(`APP ${mode}: close ${closed} ms, messages 60000 -> ${left}, 300 ms later ${still}, line moved ${after.getTime() - before.getTime()} ms, log ${JSON.stringify(lines).slice(0, 300)}`);
    return { left, still, moved: after > before };
  };
  const [off, chats] = await Promise.all([run("off"), run("chats")]);
  expect(off).toEqual({ left: 60_000, still: 60_000, moved: true });
  expect(chats.moved).toBe(true);
  expect(chats.left).toBeLessThan(60_000);
  expect(chats.left).toBeGreaterThan(0);
  expect(chats.still).toBe(chats.left);
}, 90_000);

it("go-on while the clock is three years ahead, and the clock repaired afterwards", async () => {
  const suite = await isolatedDatabase();
  try {
    await goOnLine(suite.pool, { now: new Date(Date.now() + 3 * 365 * 86_400_000).toISOString() });
    await fill(suite, 1, 1);
    await suite.pool.query("UPDATE friendships SET removed_at = clock_timestamp()");
    const later = await advanceLine(suite.pool);
    const again = await goOnLine(suite.pool);
    const step = await eraseChatStep(suite.pool, "fshp_1");
    console.log("GO-ON-YEARS", JSON.stringify({ later, again, stepOnAChatThatEndedNow: step }));
  } finally { await suite.close(); }
});

it("the commands without the row of the line", async () => {
  const suite = await isolatedDatabase();
  try {
    await fill(suite, 1, 1);
    await suite.pool.query("DELETE FROM erase_line");
    for (const command of ["check", "dry-run", "go-on"]) {
      const out: string[] = [];
      const code = await runEraseCommand(suite.pool, command, (text) => out.push(text));
      console.log("NO-LINE", command, code, JSON.stringify(out));
    }
  } finally { await suite.close(); }
});
