import { expect, it } from "vitest";
import { createHash } from "node:crypto";
import { createAppPool } from "../../projects/yaarian/services/backend/src/app.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";
import { createInvitation } from "../../projects/yaarian/services/backend/src/auth/invitations.js";
import { runSmallCleanOnce } from "../../projects/yaarian/services/backend/src/auth/small-clean.js";
import { s0Violations } from "../../projects/yaarian/services/backend/src/lock-sites.js";

const say = (name: string, value: unknown) => process.stdout.write(`PROBE ${name} ${JSON.stringify(value)}\n`);

it("connections", async () => {
  const suite = await isolatedDatabase();
  const pool = createAppPool(suite.config.DATABASE_URL, 1);
  const seed = async () => {
    const code = await createInvitation(suite.pool, 3600);
    const hash = createHash("sha256").update(code).digest("hex");
    await suite.pool.query("UPDATE invitations SET expires_at = clock_timestamp() - interval '25 hours' WHERE code_hash = $1", [hash]);
    return async () => (await suite.pool.query("SELECT 1 FROM invitations WHERE code_hash = $1", [hash])).rowCount === 0;
  };
  const run = async (name: string, p: unknown) => {
    const gone = await seed();
    const words: string[] = [];
    const t = performance.now();
    const threw = await runSmallCleanOnce(p as typeof pool, (c) => words.push(c)).then(() => false, () => true);
    const ms = Math.round(performance.now() - t);
    const result = { ms, words: words.length, threw, codeGone: await gone(), total: pool.totalCount, idle: pool.idleCount, waiting: pool.waitingCount };
    say(name, result);
    return result;
  };
  try {
    await run("healthy", pool);
    const held = await pool.connect();
    await run("full", pool);
    held.release();
    await run("after full", pool);
    let n = 0;
    await run("lost right after it was given", { connect: async () => {
      const client = await pool.connect();
      if (++n === 1) (client as unknown as { connection: { stream: { destroy(): void } } }).connection.stream.destroy();
      return client;
    } });
    await run("after lost", pool);
    n = 0;
    await run("connect throws at once, first time only", { connect: () => { if (++n === 1) throw new Error("x"); return pool.connect(); } });
    n = 0;
    let blocker: Awaited<ReturnType<typeof pool.connect>> | undefined;
    await run("full only before the second step", { connect: async () => {
      if (++n === 2) blocker = await pool.connect();
      return pool.connect();
    } });
    blocker!.release();
    await run("after", pool);
    await pool.end();
    await run("ended", pool);
  } finally {
    await suite.close();
  }
}, 40_000);

it("lock rule", () => {
  const variants: Record<string, string> = {
    plain: "UPDATE @@ SET x = 1", delete: "DELETE FROM @@", alias: "UPDATE @@ AS e SET x = 1", quoted: 'UPDATE "@@" SET x = 1',
    only: "UPDATE ONLY @@ SET x = 1", deleteOnly: "DELETE FROM ONLY @@", schema: "UPDATE public.@@ SET x = 1",
    comment: "UPDATE /* a */ @@ SET x = 1", escapedBreakBefore: "\\nUPDATE @@ SET x = 1", escapedBreakInside: "UPDATE\\nT SET x = 1",
    lineBreak: "UPDATE\n  @@ SET x = 1", truncate: "TRUNCATE @@", merge: "MERGE INTO @@ USING y ON true WHEN MATCHED THEN DELETE",
    upsert: "INSERT INTO @@ (a) VALUES (1) ON CONFLICT (a) DO UPDATE SET x = 1", forUpdate: "SELECT 1 FROM @@ FOR UPDATE",
    insertOk: "INSERT INTO @@ (a) VALUES (1)", selectOk: "SELECT 1 FROM @@",
  };
  const hit = (file: string, code: string, word: string) =>
    s0Violations(new Map([[file, code]])).some((v) => v.rule.includes(word));
  for (const [name, sql] of Object.entries(variants)) {
    say(`rule ${name}`, {
      erasures: hit("calls/x.ts", `await db.query(\`${sql.replace("@@", "account_erasures")}\`);`, "account_erasures"),
      invitations: hit("calls/x.ts", `await db.query(\`${sql.replace("@@", "invitations")}\`);`, "invitations table"),
    });
  }
  const ok = "await db.query(`SELECT 1 FROM account_erasures FOR UPDATE SKIP LOCKED`);";
  say("second statement without the lock in small-clean.ts", hit("auth/small-clean.ts",
    `${ok}\nawait db.query("UPDATE account_erasures SET x = 1");`, "account_erasures"));
  say("lock only in a comment of small-clean.ts", hit("auth/small-clean.ts",
    '// FOR UPDATE SKIP LOCKED\nawait db.query("UPDATE account_erasures SET x = 1");', "account_erasures"));
  expect(true).toBe(true);
});
