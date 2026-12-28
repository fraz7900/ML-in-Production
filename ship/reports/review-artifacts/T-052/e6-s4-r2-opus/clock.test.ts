// The database clock goes back 2 hours after statement i of the step and comes forward again after statement j, for every
// i < j, on a pair with operations, with writers only, and with neither. What the step may answer is checked on the rows.
import type { Pool, PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { consentEraseWorkSql, eraseConsentStep } from "../../projects/yaarian/services/backend/src/safety/erase/consent-step.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";
import { everything, seedAccounts, seedPair } from "./seed.mts";

const CONTROL = /^\s*(?:BEGIN|COMMIT|ROLLBACK|SET\b)/i;
const FIRST = 7; // the first due question; the six before it read the era and the pair and take the keys
const LAST = 14; // the final question

describe("clock", () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  beforeAll(async () => {
    suite = await isolatedDatabase();
    await seedAccounts(suite.pool);
    await suite.pool.query(`CREATE FUNCTION statement_timestamp() RETURNS timestamptz LANGUAGE sql STABLE AS
      $$ SELECT pg_catalog.statement_timestamp() + COALESCE(NULLIF(current_setting('test.clock_delta', true), ''), '0')::interval $$`);
  });
  afterAll(async () => { await suite.close(); });

  const work = async (id: string) => (await suite.pool.query<{ work: boolean }>(
    `SELECT ${consentEraseWorkSql("f")} AS work FROM friendships f WHERE id = $1`, [id])).rows[0]!.work;

  /** A pool whose one client runs `after(n)` behind the n-th statement that is not a control statement. */
  function watched(after: (n: number, client: PoolClient) => Promise<unknown>, seen: string[] = []): Pool {
    return { connect: async () => {
      const client = await suite.pool.connect();
      let n = 0;
      return Object.assign(Object.create(null) as PoolClient, {
        release: client.release.bind(client),
        query: async (text: string, values?: unknown[]) => {
          const result = await client.query(text, values);
          if (text === "BEGIN") await client.query("SELECT set_config('search_path', quote_ident(current_schema()) || ',pg_catalog', true)");
          if (!CONTROL.test(text)) { seen.push(text); await after(++n, client); }
          return result;
        },
      });
    } } as unknown as Pool;
  }

  it.each(["ops", "writers", "bare"] as const)("never says done while something is left: %s", async (kind) => {
    const table: string[] = [], wrong: string[] = [];
    let made = 0, id = "";
    const fresh = async () => { id = `fshp_${kind}_${++made}`; await seedPair(suite.pool, id, kind); };
    await fresh();
    for (let back = FIRST; back < LAST; back++) for (let forward = back + 1; forward <= LAST; forward++) {
      const before = await everything(suite.pool, id);
      let moves = 0;
      const answer = await eraseConsentStep(watched(async (n, client) => {
        if (n !== back && n !== forward) return;
        moves++;
        await client.query(`SET LOCAL test.clock_delta = '${n === back ? "-2 hours" : "0"}'`);
      }), id, 1).then(({ status }) => status as string, (error: { code?: string; constraint?: string; message: string }) =>
        `error ${error.code ?? error.message} ${error.constraint ?? ""}`);
      const same = await everything(suite.pool, id) === before, left = await work(id);
      table.push(`${kind} back ${back} forward ${forward} moves ${moves}: ${answer}, rows ${same ? "same" : "changed"}, work ${left}`);
      const right = answer === "erased" || answer === "nothing_left" ? !left
        : answer === "deleted_batch" ? !same : same && left;
      if (!right) wrong.push(table.at(-1)!);
      // Whatever happened, the next steps finish the pair. Only then a new one is needed.
      if (!same) {
        for (let n = 0; n < 6 && await work(id); n++) await eraseConsentStep(suite.pool, id, 1);
        if (await work(id)) wrong.push(`${table.at(-1)!}, and never finished`);
        await fresh();
      }
    }
    console.info(table.join("\n"));
    expect(wrong).toEqual([]);
    expect(table).toHaveLength(28);
  });

  it("a row that comes back in the middle: not_due once, and the next step takes it", async () => {
    await seedPair(suite.pool, "fshp_back", "bare");
    const steps = [];
    for (let n = 0; n < 2; n++) steps.push((await eraseConsentStep(suite.pool, "fshp_back", 1)).status);
    const seen: string[] = [];
    steps.push((await eraseConsentStep(watched(async (n) => {
      if (n === 12) await suite.pool.query("INSERT INTO pair_notice (friendship_id) VALUES ('fshp_back')");
    }, seen), "fshp_back", 1)).status);
    steps.push((await eraseConsentStep(suite.pool, "fshp_back", 1)).status);
    console.info(seen.map((text, index) => `${index + 1}: ${text.replace(/\s+/g, " ").slice(0, 90)}`).join("\n"));
    expect(steps).toEqual(["erased", "nothing_left", "not_due", "erased"]);
  });

  it("a row that the step cannot take: what it answers, on a pair that IS due", async () => {
    await seedPair(suite.pool, "fshp_stuck", "bare");
    await suite.pool.query("CREATE FUNCTION keep() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RETURN NULL; END'");
    await suite.pool.query("CREATE TRIGGER keep BEFORE DELETE ON pair_notice FOR EACH ROW EXECUTE FUNCTION keep()");
    const steps = [];
    for (let n = 0; n < 3; n++) steps.push((await eraseConsentStep(suite.pool, "fshp_stuck", 1)).status);
    console.info(`stuck: ${steps.join()}`);
    await suite.pool.query("DROP TRIGGER keep ON pair_notice");
    expect((await eraseConsentStep(suite.pool, "fshp_stuck", 1)).status).toBe("erased");
  });

  it("takes any outer alias but its own inner name", async () => {
    const answers: Record<string, unknown> = {};
    for (const alias of ["f", "t", "o", "c", "x", "friendships", "consents", "pair_notice", "consent_erase_row"]) {
      answers[alias] = await suite.pool.query(`SELECT ${consentEraseWorkSql(alias)} AS work FROM friendships ${alias} WHERE ${alias}.id = 'fshp_stuck'`)
        .then(({ rows }) => (rows[0] as { work: boolean }).work, (error: { code: string }) => error.code);
    }
    console.info(JSON.stringify(answers));
    expect(answers).toMatchObject({ f: false, t: false, o: false, friendships: false });
  });
});
