// What a decision answers when its connection or its time fails at a chosen moment, against what is stored. The command's
// connection goes through a proxy of this file, which sees every message to PostgreSQL. All four decisions at the COMMIT.
import { connect, createServer, type AddressInfo, type Server } from "node:net";

import { newOpaqueId } from "@yaarian/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createAppPool } from "@src/app.js";
import { change, Delivery } from "@src/delivery.js";
import { ban, lift, preserve, suspend, type DecisionServices } from "@src/staff/decide.js";
import { closeReport, openReport } from "@src/staff/store.js";

import { delay, kit, RULES, type Kit } from "./kit.js";

type Fault = "drop before" | "drop after" | "answer never" | "answer late" | "reset after";

describe("a decision whose connection fails", () => {
  let k: Kit;
  beforeAll(async () => { k = await kit(); });
  afterAll(async () => { await k?.close(); });

  async function through(fault: Fault, text: string): Promise<{ services: DecisionServices; end: () => Promise<void>; hit: () => boolean }> {
    const target = new URL(k.suite.config.DATABASE_URL);
    let hit = false;
    const server: Server = createServer((client) => {
      const upstream = connect(Number(target.port || 5432), target.hostname);
      let mute = false;
      const kept: Buffer[] = [];
      client.on("error", () => undefined);
      upstream.on("error", () => undefined);
      client.on("data", (data) => {
        if (!hit && data.includes(text)) {
          hit = true;
          if (fault === "drop before") { client.destroy(); upstream.destroy(); return; }
          mute = true;
          upstream.write(data);
          if (fault === "drop after") setTimeout(() => { client.destroy(); upstream.destroy(); }, 250);
          if (fault === "reset after") setTimeout(() => { client.resetAndDestroy(); upstream.destroy(); }, 250);
          if (fault === "answer late") setTimeout(() => { mute = false; for (const one of kept) client.write(one); }, 1_200);
          return;
        }
        upstream.write(data);
      });
      upstream.on("data", (data) => { if (mute) kept.push(data); else client.write(data); });
      client.on("close", () => upstream.destroy());
      upstream.on("close", () => client.destroy());
    });
    await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve); });
    const url = new URL(target);
    url.hostname = "127.0.0.1";
    url.port = String((server.address() as AddressInfo).port);
    // No listeners of the probe's own here: createAppPool has to bring them (K2d).
    const pool = createAppPool(url.href, 1);
    return { services: { pool, delivery: new Delivery(undefined) }, hit: () => hit,
      end: async () => { await pool.end().catch(() => undefined); server.close(); } };
  }
  const told = (work: Promise<{ answer: string }>) => work.then((x) => x.answer, (error: Error) => `throws ${error.constructor.name} ${error.message}`);
  const lines = async (id: string) => (await k.sql("SELECT action FROM staff_log WHERE account_id = $1 OR report_id = $1 ORDER BY n", [id])).map((row) => row.action as string);

  it.each([
    ["drop before", "COMMIT"], ["drop after", "COMMIT"], ["reset after", "COMMIT"], ["answer never", "COMMIT"], ["answer late", "COMMIT"],
    ["drop before", "UPDATE accounts"], ["drop after", "UPDATE accounts"], ["answer never", "UPDATE accounts"],
    ["drop after", "INSERT INTO staff_log"], ["answer never", "INSERT INTO staff_log"], ["drop after", "pg_notify"], ["answer never", "decided"],
    ["drop before", "BEGIN"], ["drop after", "BEGIN"], ["answer never", "BEGIN"], ["answer never", "pg_advisory_xact_lock"],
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
    const [row] = await k.sql("SELECT status FROM accounts WHERE id = $1", [gone.accountId]);
    const [{ open }] = await k.sql("SELECT count(*)::int AS open FROM friend_requests WHERE sender = $1 AND status = 'pending'", [gone.accountId]);
    const after = { status: row.status as string, lines: await lines(gone.accountId), open };
    ear.socket.terminate();
    await way.end();
    const again = await told(suspend(k.services, "s1", gone.accountId, RULES));
    process.stderr.write(`COMMIT ${fault} at ${text}: ${answer} | ${took} ms | ${JSON.stringify(after)} | events ${ear.told.length} | again ${again} ${JSON.stringify(await lines(gone.accountId))}\n`);
    expect(way.hit()).toBe(true);
    const stored = after.status === "suspended";
    expect(after.lines).toEqual(stored ? ["suspend"] : []);
    expect(after.open).toBe(stored ? 0 : 1);
    expect(ear.told.length).toBe(stored ? 1 : 0);
    expect(["done", "unsure", "busy", "not_stored"]).toContain(answer);
    if (answer === "done") expect(stored).toBe(true);
    if (answer === "busy" || answer === "not_stored") expect(stored).toBe(false);
    // To say it again is safe, whatever came of the first: one line at the end.
    expect([again, await lines(gone.accountId)]).toEqual([stored ? "already" : "done", ["suspend"]]);
  });

  const report = async (reporter: string, target: string) => {
    const id = newOpaqueId("rpt");
    await k.sql(`INSERT INTO reports (id, reporter, target, context, category, created_at, retain_until)
      VALUES ($1, $2, $3, 'profile', 'other', now(), now() + interval '30 days')`, [id, reporter, target]);
    return id;
  };

  it.each(["drop before", "drop after"] as const)("the other three decisions %s the COMMIT", async (fault) => {
    const got: Record<string, unknown> = {};
    for (const what of ["ban", "lift", "preserve", "already"] as const) {
      const [gone, other] = await k.two();
      const id = await report(other.accountId, gone.accountId);
      if (what === "lift") await suspend(k.services, "s1", gone.accountId, RULES);
      if (what === "already") await ban(k.services, "s1", gone.accountId, { reason: "rules" });
      const way = await through(fault, "COMMIT");
      const work = what === "ban" || what === "already" ? ban(way.services, "s1", gone.accountId, { reason: "rules" })
        : what === "lift" ? lift(way.services, "s1", gone.accountId) : preserve(way.services, "s1", id);
      const answer = await told(work);
      await delay(300);
      got[what] = { answer, status: (await k.sql("SELECT status FROM accounts WHERE id = $1", [gone.accountId]))[0].status,
        preserved: (await k.sql("SELECT preserved FROM reports WHERE id = $1", [id]))[0].preserved, lines: [...await lines(gone.accountId), ...await lines(id)].join() };
      await way.end();
    }
    process.stderr.write(`THREE ${fault} ${JSON.stringify(got, null, 1)}\n`);
    for (const one of ["ban", "lift", "preserve"]) expect((got[one] as { answer: string }).answer).toBe("unsure");
    expect((got.already as { answer: string }).answer).not.toBe("unsure");
  });

  it("answers what is held as busy, and stores nothing", async () => {
    const [gone, other] = await k.two();
    await k.people.askFriend(gone, other);
    const id = await report(other.accountId, gone.accountId);
    const holder = await k.suite.pool.connect();
    const under = async (hold: string, args: unknown[], work: () => Promise<{ answer: string }>) => {
      await holder.query("BEGIN");
      await holder.query(hold, args);
      const began = Date.now();
      try { return `${await told(work())} after ${Date.now() - began} ms`; } finally { await holder.query("ROLLBACK"); }
    };
    const held = await Promise.all([0, 1, 2, 3].map(() => k.outside.connect()));
    const began = Date.now();
    const noConnection = `${await told(ban(k.services, "s1", gone.accountId, { reason: "rules" }))} after ${Date.now() - began} ms`;
    for (const one of held) one.release();
    const got = { noConnection,
      requestHeld: await under("SELECT 1 FROM friend_requests WHERE sender = $1 FOR UPDATE", [gone.accountId], () => ban(k.services, "s1", gone.accountId, { reason: "rules" })),
      logHeld: await under("LOCK TABLE staff_log IN ACCESS EXCLUSIVE MODE", [], () => ban(k.services, "s1", gone.accountId, { reason: "rules" })),
      accountRowHeld: await under("SELECT 1 FROM accounts WHERE id = $1 FOR UPDATE", [gone.accountId], () => ban(k.services, "s1", gone.accountId, { reason: "rules" })),
      keyHeld: await under("SELECT pg_advisory_xact_lock(0, lock_seq) FROM accounts WHERE id = $1", [gone.accountId], () => lift(k.services, "s1", gone.accountId)),
      reportHeld: await under("SELECT 1 FROM reports WHERE id = $1 FOR UPDATE", [id], () => preserve(k.services, "s1", id)),
    };
    holder.release();
    process.stderr.write(`HELD ${JSON.stringify(got, null, 1)}\n`);
    for (const one of Object.values(got)) expect(one).toMatch(/^busy /);
    expect(await lines(gone.accountId)).toEqual([]);
    // Odd ends, and five at once.
    const at = (until: Date) => suspend(k.services, "s1", gone.accountId, { reason: "rules", until });
    const ends = [];
    for (const until of [new Date(NaN), new Date(0), new Date(8.64e15), new Date(-8.64e15), new Date(Date.UTC(9999, 11, 31))]) ends.push(await told(at(until)));
    const five = await Promise.all(Array.from({ length: 5 }, () => told(suspend(k.services, "s1", gone.accountId, RULES))));
    process.stderr.write(`ENDS ${ends.join()} FIVE ${five.sort().join()} ${(await lines(gone.accountId)).join()}\n`);
    expect(ends).toEqual(["bad_end", "bad_end", "bad_end", "bad_end", "done"]);
    expect(five.filter((x) => x === "done").length).toBe(1);
  });

  it("a note's and an outcome's own words, as the database counts", async () => {
    const [gone, other] = await k.two();
    const tryNote = async (outcome: string, note?: string) => {
      const id = await report(other.accountId, gone.accountId);
      await change(k.outside, (db) => openReport(db, "s1", id));
      return change(k.outside, (db) => closeReport(db, "s1", id, outcome as "no_breach", note)).catch((error: Error) => `throws ${error.constructor.name} ${error.message}`);
    };
    const got = { none: await tryNote("no_breach"), empty: await tryNote("no_breach", ""), space: await tryNote("no_breach", " "), full: await tryNote("no_breach", "\u{1F600}".repeat(500)),
      over: await tryNote("no_breach", "\u{1F600}".repeat(499) + "ab"), combining: await tryNote("no_breach", "e\u0301".repeat(250)), lone: await tryNote("no_breach", "\ud800".repeat(500)),
      nul: await tryNote("no_breach", "a\0b"), outcome: await tryNote("because"), proto: await tryNote("toString"), nullNote: await tryNote("no_breach", null as unknown as string) };
    process.stderr.write(`NOTES ${JSON.stringify(got, null, 1)}\n`);
    expect(got).toMatchObject({ none: "closed", empty: "bad_note", full: "closed", over: "bad_note", outcome: "bad_outcome" });
  });

  it("answers for ids and names of any form", async () => {
    const [gone] = await k.two();
    const ids = ["", "x", "acct_", `${gone.accountId}\0`, `${gone.accountId} `, gone.accountId.toUpperCase(), "a".repeat(100_000), newOpaqueId("acct"), "acct_'; DROP TABLE accounts;--", undefined as unknown as string, null as unknown as string, {} as string];
    const answers = [];
    for (const id of ids) answers.push(await told(ban(k.services, "s1", id, { reason: "rules" })), await told(preserve(k.services, "s1", id)));
    const staff = [];
    for (const name of ["", "S1", "s\0", "a".repeat(200), undefined as unknown as string]) staff.push(await told(ban(k.services, name, gone.accountId, { reason: "rules" })));
    const reason = await told(ban(k.services, "s1", gone.accountId, { reason: "because" as "rules" }));
    process.stderr.write(`IDS ${[...new Set(answers)].join()} STAFF ${staff.join()} REASON ${reason} ${(await k.sql("SELECT status FROM accounts WHERE id = $1", [gone.accountId]))[0].status}\n`);
    expect(new Set(answers)).toEqual(new Set(["not_found"]));
    expect([...staff, reason].filter((x) => x !== "not_stored")).toEqual([]);
    expect(await lines(gone.accountId)).toEqual([]);
  });
});
