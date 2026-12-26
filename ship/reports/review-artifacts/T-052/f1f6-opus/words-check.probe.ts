// T-052 F6 review (opus): what the operator hears and sees. Expectations are the design's and the README's.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { createLogging } from "../../projects/yaarian/services/backend/src/logging.js";
import { createEraseLoop } from "../../projects/yaarian/services/backend/src/safety/erase/loop.js";
import { runEraseCommand } from "../../projects/yaarian/services/backend/src/safety/erase/main.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

const backend = fileURLToPath(new URL("../../projects/yaarian/services/backend/", import.meta.url));
type Suite = Awaited<ReturnType<typeof isolatedDatabase>>;

async function endedPair(suite: Suite, n: string, hoursAgo: number, messages = 1) {
  const [a, b] = [`acct_${n}a_00000000000000`, `acct_${n}b_00000000000000`];
  for (const id of [a, b]) {
    await suite.pool.query(`INSERT INTO accounts (id, handle, terms_version, declared_adult, status)
      VALUES ($1, $2, '2026-01-01', true, 'active')`, [id, id.slice(5, 20)]);
  }
  await suite.pool.query(`INSERT INTO friendships (id, account_a, account_b, since, removed_at)
    VALUES ($1, $2, $3, clock_timestamp() - interval '900 hours', clock_timestamp() - $4 * interval '1 hour')`,
  [`fshp_${n}`, a, b, hoursAgo]);
  await suite.pool.query(`INSERT INTO messages (id, friendship_id, sender, text, sent_at)
    SELECT 'msg_' || $1 || '_' || g, $2, $3, 't', clock_timestamp() - interval '800 hours' FROM generate_series(1, $4::int) g`,
  [n, `fshp_${n}`, b, messages]);
  return `fshp_${n}`;
}
const line = (suite: Suite, hours: number) =>
  suite.pool.query("UPDATE erase_line SET line = clock_timestamp() - $1 * interval '1 hour' WHERE id = 1", [hours]);

describe("words in the log", () => {
  it.each(["erase_failed", "erase_waits_for_clock", "erase_late"] as const)("%s is written by the server's own log", (word) => {
    const lines: string[] = [];
    createLogging((text) => lines.push(text)).warnNotice(word);
    expect(lines).toEqual([`{"error":"${word}"}\n`]);
  });

  it("control: call_must_end_failed is written", () => {
    const lines: string[] = [];
    createLogging((text) => lines.push(text)).warnNotice("call_must_end_failed");
    expect(lines).toHaveLength(1);
  });

  it("the loop with the server's log says that it waits for the clock", async () => {
    const suite = await isolatedDatabase();
    const lines: string[] = [];
    try {
      await line(suite, 100);
      const loop = createEraseLoop({ pool: suite.pool, mode: "chats", warn: createLogging((text) => lines.push(text)).warnNotice });
      await loop.tick();
      await loop.close();
      expect(lines).toEqual(["{\"error\":\"erase_waits_for_clock\"}\n"]);
    } finally { await suite.close(); }
  });
});

describe("a chat that ended 100 hours ago while the line stands", () => {
  it("erase check says late and exits 1; the loop says erase_late", async () => {
    const suite = await isolatedDatabase();
    const words: string[] = [];
    const out: string[] = [];
    try {
      // The server was down (or the clock was wrong) for 4 days: the line is 60 h behind its place.
      await endedPair(suite, "late", 100);
      await line(suite, 108);
      const loop = createEraseLoop({ pool: suite.pool, mode: "chats", warn: (word) => words.push(word) });
      await loop.tick();
      await loop.close();
      const code = await runEraseCommand(suite.pool, "check", (text) => out.push(text));
      console.log("CHECK-WHILE-WAITING", JSON.stringify({ code, out, words }));
      expect.soft(code).toBe(1);
      expect.soft(words).toContain("erase_late");
    } finally { await suite.close(); }
  });

  it("mode off: a late chat is named", async () => {
    const suite = await isolatedDatabase();
    const words: string[] = [];
    try {
      await endedPair(suite, "off", 100);
      await line(suite, 48);
      const loop = createEraseLoop({ pool: suite.pool, mode: "off", warn: (word) => words.push(word) });
      await loop.tick();
      await loop.close();
      console.log("OFF-LATE", JSON.stringify(words));
    } finally { await suite.close(); }
  });
});

describe("the loop's own clock", () => {
  it("a word is said again after the machine's clock was set back", async () => {
    const suite = await isolatedDatabase();
    const words: string[] = [];
    let at = Date.now() + 30 * 3_600_000;
    try {
      await line(suite, 100);
      const loop = createEraseLoop({ pool: suite.pool, mode: "chats", warn: (word) => words.push(word), now: () => at });
      await loop.tick();
      at -= 30 * 3_600_000;
      for (let minute = 0; minute < 10; minute++) { at += 60_000; await loop.tick(); }
      await loop.close();
      console.log("CLOCK-BACK words in 11 waiting minutes:", words.length);
      expect(words.length).toBeGreaterThan(5);
    } finally { await suite.close(); }
  });
});

describe("the commands in a hurry", () => {
  const cli = (args: string[], env: Record<string, string | undefined>, script = "dist/safety/erase/main.js") => {
    const all: Record<string, string | undefined> = { PATH: process.env.PATH, HOME: process.env.HOME, ...env };
    const { status, stdout, stderr } = spawnSync(process.execPath, [script, ...args], { cwd: backend, env: all as never, encoding: "utf8", timeout: 20_000 });
    return { status, stdout: stdout.slice(0, 400), stderr: stderr.slice(0, 700) };
  };
  it("prints what each does", async () => {
    const suite = await isolatedDatabase();
    try {
      await endedPair(suite, "cli", 90);
      await line(suite, 48);
      const good = { DEPLOY_ENV: "test", DATABASE_URL: suite.config.DATABASE_URL };
      console.log("CLI check", JSON.stringify(cli(["check"], good)));
      console.log("CLI nothing", JSON.stringify(cli([], good)));
      console.log("CLI no DEPLOY_ENV", JSON.stringify(cli(["check"], { DATABASE_URL: suite.config.DATABASE_URL })));
      console.log("CLI ERASING=all", JSON.stringify(cli(["check"], { ...good, ERASING: "all" })));
      console.log("CLI bad setting", JSON.stringify(cli(["check"], { ...good, DATABASE_URL: "SECRETWORD-not-a-url" })));
      console.log("CLI through another path", JSON.stringify(cli(["check"], good, `/proc/self/cwd/dist/safety/erase/main.js`)));
      // The machine's clock is ahead by years: nothing in the reply says so beforehand.
      const lines: string[] = [];
      await runEraseCommand(suite.pool, "go-on", (text) => lines.push(text));
      console.log("CLI go-on", JSON.stringify(lines));
    } finally { await suite.close(); }
  });
});

describe("the queue", () => {
  it("60 pairs that fail do not keep a good one from being erased for ever", async () => {
    const suite = await isolatedDatabase();
    const holder = await suite.pool.connect();
    try {
      const bad: string[] = [];
      for (let i = 0; i < 60; i++) bad.push(await endedPair(suite, `bad${i}`, 200 - i, 0));
      const good = await endedPair(suite, "good", 70, 1);
      await line(suite, 48);
      await holder.query("BEGIN");
      await holder.query("SELECT 1 FROM friendships WHERE id = ANY($1) FOR UPDATE", [bad]);
      // Ten failures a minute, as with the real budget of 10 s and the 1 s of a statement: here 250 ms each in 2.5 s.
      const loop = createEraseLoop({ pool: suite.pool, mode: "chats", warn: () => undefined, budgetMs: 2_400 });
      let minutes = 0;
      const done = async () => (await suite.pool.query("SELECT 1 FROM friendships WHERE id = $1 AND chat_erased_at IS NOT NULL", [good])).rowCount;
      while (!await done() && minutes < 9) { await loop.tick(); minutes++; }
      await loop.close();
      console.log("QUEUE erased after minutes:", await done() ? minutes : `never in ${minutes}`);
    } finally { await holder.query("ROLLBACK"); holder.release(); await suite.close(); }
  }, 120_000);
});
