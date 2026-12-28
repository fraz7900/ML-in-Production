// 1. Other ways to write, move or drop lockErasePair, each with the pair's key SHARED where it is still in db.ts: what does the
//    scan say? 2. The consent step with the test's trigger and every answer of the database late: which error?
import { readdirSync, readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { buildApp } from "@src/app.js";
import { RateLimiter } from "@src/limits.js";
import { s0Violations } from "@src/lock-sites.js";
import { idleMedia } from "@src/pair-lock-harness.js";
import { eraseConsentStep } from "@src/safety/erase/consent-step.js";
import { callPeople } from "@src/test-call-ends.js";
import { isolatedDatabase } from "@src/test-db.js";

const SRC = new URL("../../projects/yaarian/services/backend/src/", import.meta.url).pathname;
const production = () => new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
  .map((entry) => [entry, readFileSync(`${SRC}${entry}`, "utf8")] as const));
const HEAD = "export async function lockErasePair(db: PoolClient, friendshipId: string): Promise<boolean> {";
const shared = (text: string) => text.replace("SELECT pg_advisory_xact_lock(LEAST(", "SELECT pg_advisory_xact_lock_shared(LEAST(");
const swap = (text: string, to: string) => { expect(text.split(HEAD)).toHaveLength(2); return text.replace(HEAD, to); };

it("scan shapes", () => {
  const shapes: [string, (db: string) => string][] = [
    ["real", (db) => db],
    ["function, shared", (db) => shared(db)],
    ["arrow const, right key", (db) => swap(db, "export const lockErasePair = async (db: PoolClient, friendshipId: string): Promise<boolean> => {")],
    ["arrow const, shared", (db) => shared(swap(db, "export const lockErasePair = async (db: PoolClient, friendshipId: string): Promise<boolean> => {"))],
    ["typed arrow const, shared", (db) => shared(swap(db, "export const lockErasePair: Take = async (db, friendshipId) => {"))],
    ["function expression const, shared", (db) => shared(swap(db, "export const lockErasePair = async function (db: PoolClient, friendshipId: string): Promise<boolean> {"))],
    ["let, shared", (db) => shared(swap(db, "export let lockErasePair = async (db: PoolClient, friendshipId: string): Promise<boolean> => {"))],
    ["re-exported from elsewhere", (db) => `export { lockErasePair } from "./keys.js";\n${swap(db, HEAD.replace("lockErasePair", "lockOther"))}`],
    ["renamed", (db) => swap(db, HEAD.replace("lockErasePair", "lockOther"))],
  ];
  for (const [name, change] of shapes) {
    const sources = production();
    const rules = s0Violations(sources.set("db.ts", change(sources.get("db.ts")!)));
    process.stdout.write(`SHAPE ${name}: ${rules.map(({ rule }) => rule).join(" | ") || "NOTHING SAID"}\n`);
  }
  const without = production();
  without.delete("safety/erase/call-step.ts");
  process.stdout.write(`SHAPE step file absent, helper there: ${s0Violations(without).length} violations\n`);
});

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
  const seen: Record<string, number> = {};
  for (const late of [0, 1, 3, 5, 8, 12, 16, 20, 25, 30, 40, 50, 60, 80, 100, 130, 160, 200, 300, 450]) {
    const pool = { connect: async () => {
      const client = await suite.pool.connect();
      return Object.create(client, {
        release: { value: (...args: []) => client.release(...args) },
        query: { value: async (...args: [string]) => {
          const answer = await client.query(...args);
          await new Promise((done) => setTimeout(done, late));
          return answer;
        } },
      });
    } } as unknown as typeof suite.pool;
    const said = await eraseConsentStep(pool, id, era).then((r) => `RESOLVED ${JSON.stringify(r)}`, (e: Error) => e.message);
    seen[said] = (seen[said] ?? 0) + 1;
    process.stdout.write(`LATE ${late} ms: ${said}\n`);
  }
  expect(Object.keys(seen).every((said) => /statement timeout|Query read timeout/.test(said))).toBe(true);
});
