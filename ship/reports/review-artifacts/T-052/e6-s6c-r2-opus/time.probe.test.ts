// How long do the deletes of the consent step last with the test's trigger, when no limit is near (FAULT=c_measure), and with
// which error does the real step stop (no FAULT)? And how often does the trigger run, on which table?
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { buildApp } from "@src/app.js";
import { RateLimiter } from "@src/limits.js";
import { idleMedia } from "@src/pair-lock-harness.js";
import { eraseConsentStep } from "@src/safety/erase/consent-step.js";
import { callPeople } from "@src/test-call-ends.js";
import { isolatedDatabase } from "@src/test-db.js";

const TABLES = ["consent_ops", "consent_writers", "consent_owners", "consents", "pair_notice"];
let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
let app: ReturnType<typeof buildApp>;
beforeAll(async () => {
  vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
  suite = await isolatedDatabase();
  app = buildApp({ ...suite, media: idleMedia, config: { ...suite.config, CONSENT_V3_ENABLED: true } });
});
afterAll(async () => { try { await app.close(); } finally { await suite.close(); } });

it("measures", async () => {
  const people = callPeople(app, suite.pool);
  const sql = async (text: string, values: unknown[] = []) => (await suite.pool.query(text, values)).rows;
  await sql("CREATE SEQUENCE ran");
  await sql(`CREATE FUNCTION slow() RETURNS trigger LANGUAGE plpgsql AS
    $$BEGIN PERFORM nextval('ran'); RAISE WARNING 'ran on %', TG_TABLE_NAME; PERFORM pg_sleep(0.26); RETURN NULL; END$$`);
  const era = Number((await sql("SELECT era FROM consent_era"))[0].era);
  for (const round of [1, 2, 3]) {
    const [a, b] = [await people.person(), await people.person()];
    const id = await people.enabled(a, b);
    await sql("UPDATE friendships SET removed_at = clock_timestamp() - interval '49 hours' WHERE id = $1", [id]);
    await sql("UPDATE erase_line SET line = clock_timestamp()");
    const rows = await Promise.all(TABLES.map(async (t) => Number((await sql(`SELECT count(*) AS n FROM ${t} WHERE friendship_id = $1`, [id]))[0].n)));
    for (const t of TABLES) await sql(`CREATE TRIGGER slow BEFORE DELETE ON ${t} FOR EACH STATEMENT EXECUTE FUNCTION slow()`);
    await sql("SELECT setval('ran', 1, false)");
    const started = performance.now();
    const said = await eraseConsentStep(suite.pool, id, era).then((r) => JSON.stringify(r), (e: Error & { code?: string }) => `${e.code}: ${e.message}`);
    const took = Math.round(performance.now() - started);
    const { last_value: n, is_called } = (await sql("SELECT last_value, is_called FROM ran"))[0];
    process.stdout.write(`PROBE round ${round}: rows ${rows}; ${took} ms; trigger ran ${is_called ? n : 0} times; ${said}\n`);
    for (const t of TABLES) await sql(`DROP TRIGGER slow ON ${t}`);
  }
  expect(era).toBeGreaterThan(0);
});
