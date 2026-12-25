// T-053 K2d: what the staff command needs from a decision (F-T-053-238, 240, 242, 256).
import { execFile } from "node:child_process";
import { connect, createServer, type AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { newOpaqueId } from "@yaarian/shared";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp, createAppPool } from "../app.js";
import { Delivery } from "../delivery.js";
import { RateLimiter } from "../limits.js";
import { idleMedia } from "../pair-lock-harness.js";
import { againOn503, callPeople, type Person } from "../test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "../test-db.js";
import { ban, lift, preserve, suspend, type DecisionServices } from "./decide.js";

describe.skipIf(skipDbTests)("decisions for the command (requires compose)", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  let outside: Pool;
  let services: DecisionServices;
  const sql = async (text: string, args: unknown[] = []) => (await suite.pool.query(text, args)).rows;
  const RULES = { reason: "rules", until: "until_lifted" } as const;
  const status = async (id: string) => (await sql("SELECT status FROM accounts WHERE id = $1", [id]))[0].status as string;
  const lines = async (id: string) => sql("SELECT action, reason, suspended_until FROM staff_log WHERE account_id = $1 ORDER BY n", [id]);

  beforeAll(async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    suite = await isolatedDatabase();
    app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia,
      log: () => undefined });
    await app.ready();
    people = callPeople(app, suite.pool);
    outside = createAppPool(suite.config.DATABASE_URL, 2);
    services = { pool: outside, delivery: new Delivery(undefined) };
  }, 60_000);
  afterAll(async () => {
    await app?.close();
    await outside?.end();
    await suite?.close();
    vi.restoreAllMocks();
  }, 20_000);

  it("answers already for the same suspension again, with nothing stored and no line", async () => {
    const gone = await people.person();
    const until = new Date("2030-01-01T00:00:00Z");
    const give = (reason: "spam" | "rules", end: Date | "until_lifted") =>
      suspend(services, "s1", gone.accountId, { reason, until: end });
    expect([await give("spam", until), await give("spam", until)]).toEqual([{ answer: "done" }, { answer: "already" }]);
    expect(await lines(gone.accountId)).toEqual([{ action: "suspend", reason: "spam", suspended_until: until }]);
    // Another reason or another end is another suspension.
    expect([await give("rules", until), await give("rules", "until_lifted"), await give("rules", "until_lifted")])
      .toEqual([{ answer: "done" }, { answer: "done" }, { answer: "already" }]);
    expect(await ban(services, "s1", gone.accountId, { reason: "harassment" })).toEqual({ answer: "done" });
    expect((await lines(gone.accountId)).at(-1)).toEqual({ action: "ban", reason: "harassment", suspended_until: null });
    expect((await people.send("GET", "/v1/account/status", gone)).json()).toMatchObject({ status: "banned" });
  });

  it("says unsure when the COMMIT got no answer in time, and not_stored when the work itself failed", async () => {
    const gone = await people.person();
    await sql(`CREATE FUNCTION k2d_slow() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM pg_sleep(5); RETURN NULL; END $$`);
    // Deferred: it runs at the COMMIT, after all the work.
    await sql(`CREATE CONSTRAINT TRIGGER k2d_slow AFTER INSERT ON staff_log DEFERRABLE INITIALLY DEFERRED
      FOR EACH ROW EXECUTE FUNCTION k2d_slow()`);
    try {
      expect(await ban(services, "s1", gone.accountId, { reason: "rules" })).toEqual({ answer: "unsure" });
    } finally {
      await sql("DROP TRIGGER k2d_slow ON staff_log");
      await sql("DROP FUNCTION k2d_slow");
    }
    expect(await ban(services, "SECRET", gone.accountId, { reason: "rules" })).toEqual({ answer: "not_stored" });
    expect(await status(gone.accountId)).toBe("active");
  });

  it("answers busy while the log is held, and not_found for what cannot be an id", async () => {
    const gone = await people.person();
    const holder = await suite.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("LOCK TABLE staff_log IN ACCESS EXCLUSIVE MODE");
      expect(await ban(services, "s1", gone.accountId, { reason: "rules" })).toEqual({ answer: "busy" });
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
    expect([await status(gone.accountId), await lines(gone.accountId)]).toEqual(["active", []]);
    for (const id of ["acct_\0", "", newOpaqueId("rpt")]) {
      expect([await ban(services, "s1", id, { reason: "rules" }), await lift(services, "s1", id), await preserve(services, "s1", `${id}\0`)])
        .toEqual(Array(3).fill({ answer: "not_found" }));
    }
  });

  it("judges the end by the database's clock, not by the command's", async () => {
    const gone = await people.person();
    const until = new Date(Date.now() - 1_000);
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() - 86_400_000 });
    try {
      expect(await suspend(services, "s1", gone.accountId, { reason: "rules", until })).toEqual({ answer: "bad_end" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("follows three replacements in a row", async () => {
    const first = await people.person();
    let last: Person = first;
    for (let n = 0; n < 3; n++) last = (await againOn503(await people.closing(last))).json<Person>();
    expect(await suspend(services, "s1", first.accountId, RULES)).toEqual({ answer: "done", successor: last.accountId });
  });

  // The command's connection goes through a proxy that breaks it at the COMMIT, before or after PostgreSQL has it.
  it.each(["before", "after"])("ends a command of its own with a fixed answer when the connection breaks %s the COMMIT", async (when) => {
    const gone = await people.person();
    const target = new URL(suite.config.DATABASE_URL);
    const proxy = createServer((client) => {
      const upstream = connect(Number(target.port || 5432), target.hostname);
      let mute = false;
      const end = () => { client.destroy(); upstream.destroy(); };
      client.on("error", end).on("close", end);
      upstream.on("error", end).on("close", end).on("data", (data) => { if (!mute) client.write(data); });
      client.on("data", (data) => {
        if (!data.includes("COMMIT")) { upstream.write(data); return; }
        if (when === "before") { end(); return; }
        mute = true;
        upstream.write(data);
        setTimeout(end, 200);
      });
    });
    await new Promise<void>((resolve) => { proxy.listen(0, "127.0.0.1", resolve); });
    const url = new URL(target);
    url.hostname = "127.0.0.1";
    url.port = String((proxy.address() as AddressInfo).port);
    try {
      // A crash rejects here: exit 1 and a stack.
      const { stdout, stderr } = await promisify(execFile)(process.execPath,
        ["--import", "tsx", "src/staff/test-decide-command.ts", gone.accountId],
        { cwd: fileURLToPath(new URL("../..", import.meta.url)), env: { ...process.env, DECIDE_DATABASE_URL: url.href } });
      expect(JSON.parse(stdout)).toMatchObject({ answer: "unsure" });
      expect(stderr).toBe("");
    } finally {
      proxy.close();
    }
    expect(await status(gone.accountId)).toBe(when === "after" ? "suspended" : "active");
  });
});
