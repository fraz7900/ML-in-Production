// The consent step with the test's trigger and every answer of the database late: does the right program always stop with one
// of the two errors that the test accepts? (Corrected part 2 of shapes.probe.test.ts: there my wrapped client was read-only.)
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { buildApp } from "@src/app.js";
import { RateLimiter } from "@src/limits.js";
import { idleMedia } from "@src/pair-lock-harness.js";
import { eraseConsentStep } from "@src/safety/erase/consent-step.js";
import { callPeople } from "@src/test-call-ends.js";
import { isolatedDatabase } from "@src/test-db.js";

let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
let app: ReturnType<typeof buildApp>;
beforeAll(async () => {
  vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
  suite = await isolatedDatabase();
  app = buildApp({ ...suite, media: idleMedia, config: { ...suite.config, CONSENT_V3_ENABLED: true } });
});
afterAll(async () => { try { await app.close(); } finally { await suite.close(); } });

it("late answers", async () => {
  const people = callPeople(app, suite.pool);
  const sql = async (text: string, values: unknown[] = []) => (await suite.pool.query(text, values)).rows;
  const [a, b] = [await people.person(), await people.person()];
  const id = await people.enabled(a, b);
  await sql("UPDATE friendships SET removed_at = clock_timestamp() - interval '49 hours' WHERE id = $1", [id]);
  await sql("UPDATE erase_line SET line = clock_timestamp()");
  await sql("CREATE FUNCTION slow() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN PERFORM pg_sleep(0.26); RETURN NULL; END'");
  for (const t of ["consent_ops", "consent_writers", "consent_owners", "consents", "pair_notice"]) {
    await sql(`CREATE TRIGGER slow BEFORE DELETE ON ${t} FOR EACH STATEMENT EXECUTE FUNCTION slow()`);
  }
  const era = Number((await sql("SELECT era FROM consent_era"))[0].era);
  const seen = new Set<string>();
  for (const late of [0, 1, 2, 3, 5, 8, 10, 12, 14, 16, 18, 20, 25, 30, 40, 50, 60, 80, 100, 130, 160, 200, 300, 450]) {
    const pool = { connect: async () => {
      const client = await suite.pool.connect();
      const query = async (...args: [string]) => {
        const answer = await client.query(...args);
        await new Promise((done) => setTimeout(done, late));
        return answer;
      };
      return Object.create(client, {
        release: { writable: true, configurable: true, value: (...args: []) => client.release(...args) },
        query: { writable: true, configurable: true, value: query },
      });
    } } as unknown as typeof suite.pool;
    const said = await eraseConsentStep(pool, id, era).then((r) => `RESOLVED ${JSON.stringify(r)}`, (e: Error) => e.message);
    seen.add(said);
    process.stdout.write(`LATE ${late} ms: ${said}\n`);
  }
  expect([...seen].filter((said) => !/statement timeout|Query read timeout/.test(said))).toEqual([]);
});
