// Decision and line: both or neither, and what the staff member is told, when the connection or the time fails at a chosen
// moment. The command's connection goes through a proxy of this file, which sees every message to PostgreSQL.
import { connect, createServer, type AddressInfo, type Server } from "node:net";

import { newOpaqueId } from "@yaarian/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createAppPool } from "@src/app.js";
import { Delivery } from "@src/delivery.js";
import { ban, lift, preserve, suspend, type DecisionServices } from "@src/staff/decide.js";

import { delay, kit, RULES, type Kit } from "./kit.js";

type Fault = "none" | "drop before" | "drop after" | "answer never" | "answer late";

describe("a decision whose connection fails", () => {
  let k: Kit;
  beforeAll(async () => { k = await kit(); });
  afterAll(async () => { await k?.close(); });

  // What reaches PostgreSQL is cut at the first message that holds `text`.
  async function through(fault: Fault, text: string): Promise<{ services: DecisionServices; end: () => Promise<void>; hit: () => boolean }> {
    const target = new URL(k.suite.config.DATABASE_URL);
    let hit = false;
    const server: Server = createServer((client) => {
      const upstream = connect(Number(target.port || 5432), target.hostname);
      let mute = false;
      client.on("error", () => undefined);
      upstream.on("error", () => undefined);
      client.on("data", (data) => {
        if (fault !== "none" && !hit && data.includes(text)) {
          hit = true;
          if (fault === "drop before") { client.destroy(); upstream.destroy(); return; }
          mute = true;
          upstream.write(data);
          if (fault === "drop after") setTimeout(() => { client.destroy(); upstream.destroy(); }, 250);
          if (fault === "answer late") setTimeout(() => { mute = false; for (const one of kept) client.write(one); }, 1_200);
          return;
        }
        upstream.write(data);
      });
      const kept: Buffer[] = [];
      upstream.on("data", (data) => { if (mute) kept.push(data); else client.write(data); });
      client.on("close", () => upstream.destroy());
      upstream.on("close", () => client.destroy());
    });
    await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve); });
    const url = new URL(target);
    url.hostname = "127.0.0.1";
    url.port = String((server.address() as AddressInfo).port);
    const pool = createAppPool(url.href, 1);
    pool.on("error", () => undefined);
    // Without this a broken connection is an uncaught exception of the process: crash.probe.test.ts shows it.
    pool.on("connect", (one) => { one.on("error", () => undefined); });
    return { services: { pool, delivery: new Delivery(undefined) }, hit: () => hit,
      end: async () => { await pool.end().catch(() => undefined); server.close(); } };
  }
  const state = async (id: string) => ({
    status: (await k.sql("SELECT status FROM accounts WHERE id = $1", [id]))[0].status as string,
    lines: (await k.sql("SELECT action FROM staff_log WHERE account_id = $1 ORDER BY n", [id])).map((row) => row.action as string),
    open: Number((await k.sql("SELECT count(*) AS n FROM friend_requests WHERE sender = $1 AND status = 'pending'", [id]))[0].n) });
  const told = (work: Promise<{ answer: string }>) => work.then((x) => x.answer, (error: Error) =>
    `throws ${error.constructor.name} ${error.message} ${Object.getOwnPropertyNames(error).filter((x) => !["stack", "message"].includes(x)).join()}`);

  it.each([
    ["drop before", "COMMIT"], ["drop after", "COMMIT"], ["answer never", "COMMIT"], ["answer late", "COMMIT"],
    ["drop before", "UPDATE accounts"], ["drop after", "UPDATE accounts"], ["answer never", "UPDATE accounts"],
    ["drop after", "INSERT INTO staff_log"], ["answer never", "INSERT INTO staff_log"], ["drop after", "pg_notify"],
    ["drop before", "BEGIN"], ["answer never", "BEGIN"], ["answer never", "pg_advisory_xact_lock"],
  ] as [Fault, string][])("%s at %s", async (fault, text) => {
    const [gone, other] = await k.two();
    await k.people.askFriend(gone, other);
    const ear = await k.listen(other, gone);
    await delay(150);
    ear.told.length = 0;
    const way = await through(fault, text);
    const began = Date.now();
    const answer = await told(suspend(way.services, "s1", gone.accountId, RULES));
    const took = Date.now() - began;
    await delay(700);
    const after = await state(gone.accountId);
    ear.socket.terminate();
    await way.end();
    const again = await told(suspend(k.services, "s1", gone.accountId, RULES));
    process.stderr.write(`COMMIT ${fault} at ${text}: ${answer} | ${took} ms | ${JSON.stringify(after)} | events ${ear.told.length} | again ${again} ${JSON.stringify((await state(gone.accountId)).lines)}\n`);
    expect(way.hit()).toBe(true);
    const stored = after.status === "suspended";
    expect(after.lines).toEqual(stored ? ["suspend"] : []);
    expect(after.open).toBe(stored ? 0 : 1);
    expect(ear.told.length).toBe(stored ? 1 : 0);
    if (answer === "done") expect(stored).toBe(true);
    if (answer === "busy") expect(stored).toBe(false);
  });

  it("has a time-out in the log line, or a held request, answered as what it is", async () => {
    const [gone, other] = await k.two();
    await k.people.askFriend(gone, other);
    const holder = await k.suite.pool.connect();
    const under = async (hold: string, args: unknown[], work: () => Promise<{ answer: string }>) => {
      await holder.query("BEGIN");
      await holder.query(hold, args);
      const began = Date.now();
      try { return `${await told(work())} after ${Date.now() - began} ms`; } finally { await holder.query("ROLLBACK"); }
    };
    const id = newOpaqueId("rpt");
    await k.sql(`INSERT INTO reports (id, reporter, target, context, category, created_at, retain_until)
      VALUES ($1, $2, $3, 'profile', 'other', now(), now() + interval '30 days')`, [id, other.accountId, gone.accountId]);
    const got = {
      requestHeld: await under("SELECT 1 FROM friend_requests WHERE sender = $1 FOR UPDATE", [gone.accountId], () => ban(k.services, "s1", gone.accountId, { reason: "rules" })),
      logHeld: await under("LOCK TABLE staff_log IN ACCESS EXCLUSIVE MODE", [], () => ban(k.services, "s1", gone.accountId, { reason: "rules" })),
      accountRowHeld: await under("SELECT 1 FROM accounts WHERE id = $1 FOR UPDATE", [gone.accountId], () => ban(k.services, "s1", gone.accountId, { reason: "rules" })),
      reportHeld: await under("SELECT 1 FROM reports WHERE id = $1 FOR UPDATE", [id], () => preserve(k.services, "s1", id)),
    };
    process.stderr.write(`HELD ${JSON.stringify(got, null, 1)}\n${JSON.stringify(await state(gone.accountId))} ${JSON.stringify(await k.sql("SELECT preserved FROM reports WHERE id = $1", [id]))}\n`);
    holder.release();
    expect(await state(gone.accountId)).toEqual({ status: "active", lines: [], open: 1 });
    expect(await k.sql("SELECT 1 FROM staff_log WHERE report_id = $1", [id])).toEqual([]);
    // Five at once: once done, with one line.
    const five = await Promise.all(Array.from({ length: 5 }, () => told(preserve(k.services, "s1", id))));
    expect(five.sort()).toEqual(["already", "already", "already", "already", "done"]);
    expect(await k.sql("SELECT action FROM staff_log WHERE report_id = $1", [id])).toEqual([{ action: "preserve" }]);
    expect(await told(lift(k.services, "s1", gone.accountId))).toBe("already");
  });
});
