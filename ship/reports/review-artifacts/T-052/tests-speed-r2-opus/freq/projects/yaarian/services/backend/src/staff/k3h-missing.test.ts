// T-053 K3h: missing tests for 551, 468, 479, 491, 661, 662 and 622.
import { createHash, randomUUID } from "node:crypto";
import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";

import { buildApp, createAppPool } from "../app.js";
import { Delivery } from "../delivery.js";
import { lockAccountForStatus } from "../db.js";
import { idleMedia } from "../pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "../test-db.js";
import { closeForPerson, makeInvitation } from "./codes.js";
import { ban, lift, suspend, type ExpectedAccount } from "./decide.js";
import { decisionsOn, PERSON_READS } from "./decisions.js";
import { runMenu } from "./menu.js";
import { readAccountConfirm, type Friendship } from "./read.js";
import { readReport, type ReportView } from "./report.js";
import { inForceScreen, reportScreen } from "./screens.js";
import { ENDED_CHANNEL } from "./tell.js";
import { openTerminal } from "./terminal.js";
import { readFixtures } from "./test-read-fixtures.js";

describe("T-053 K3h: 468 remaining sentences and 622 SIGCONT line clear", () => {
  const sample = (over: Partial<ReportView> = {}): ReportView => ({
    reportId: "rpt_h", category: "harassment", context: "chat", at: new Date("2026-12-20T10:00:00Z"),
    preserved: false, openedBefore: false, result: null, youKnowThem: false, keptBio: null,
    words: { unframed: "words" },
    message: null,
    call: null,
    friendship: null,
    reporterBlocked: false,
    reported: { accountId: "acct_b", handle: { unframed: "target_h" }, interests: [{ unframed: "art" }],
      languages: [{ unframed: "en" }], bio: null, createdAt: new Date("2026-12-01T00:00:00Z"),
      status: "active", until: null, reason: null, newerAccount: false, deletedByPerson: false },
    others: { reports: 3, otherPeople: 2, byThisReporter: 1, noBreach: 1, falseReports: 2, categories: [] },
    decisions: [],
    reporter: { handle: { unframed: "rep_h" }, reports: 3, people: 2, noBreach: 1, falseReports: 2 },
    samePair: ["rpt_h"],
    ...over,
  });

  it("468: unknown-block-is-no, own-line-hidden, and falseReports vs noBreach counts", () => {
    const out = reportScreen(sample(), 80).join("\n");
    expect(out).toContain("Of the other reports, closed as no breach: 1, as false: 2.");
    const force = inForceScreen({ page: 0, total: 2, list: [
      { accountId: "acct_a", handle: { unframed: "own_h" }, status: "suspended", until: null, reason: "rules",
        own: true, deletedByPerson: false, reports: 1, reporterBlocked: null },
      { accountId: "acct_b", handle: { unframed: "other_h" }, status: "banned", until: null, reason: "rules",
        own: false, deletedByPerson: false, reports: 1, reporterBlocked: null },
    ] }, 80).join("\n");
    expect(force).toContain("Your own account. No decision about it is made here.");
    expect(force).toContain("A reporter has blocked this person: not known.");
  });

  it("622: SIGCONT clears letters typed before Ctrl-Z so they are never submitted unseen", async () => {
    const input = Object.assign(new PassThrough(), { setRawMode: () => input, isTTY: true });
    const output = Object.assign(new PassThrough(), { columns: 80, isTTY: true });
    const written: string[] = [];
    output.on("data", (chunk) => written.push(chunk.toString("utf8")));
    const term = openTerminal(input as unknown as NodeJS.ReadStream, output as unknown as NodeJS.WriteStream);
    try {
      term.print(["Report header"]);
      const pending = term.ask("Type ban: ");
      input.write("ban");
      await new Promise((r) => setImmediate(r));
      process.emit("SIGCONT");
      input.write("\n");
      expect(await pending).toBe("");
      expect(written.join("")).toContain("Report header");
    } finally {
      term.close();
    }
  });
});

describe.skipIf(skipDbTests)("T-053 K3h: missing fault coverage (551, 479, 491, 662)", { timeout: 60_000 }, () => {
  const t = readFixtures();
  const services = () => ({ pool: t.pool, delivery: new Delivery(undefined) });
  const staff = { staff: "s1" };

  async function play(inputs: Array<string | (() => Promise<string> | string)>) {
    const screen: string[] = [];
    await runMenu({
      pool: t.pool, reader: staff, retentionDays: 30, adultsOnly: false,
      act: decisionsOn(t.pool, "s1"),
      terminal: {
        width: () => 80, clear: () => {}, print: (l) => screen.push(...l),
        ask: async (p) => {
          screen.push(p);
          const next = inputs.shift();
          if (next === undefined) throw new Error(`unexpected prompt: ${p}`);
          return typeof next === "function" ? await next() : next;
        },
      },
    });
    return screen.join("\n");
  }

  it("551 bar-is-any-line: person barred a second time is liftable from the menu", async () => {
    const [a, b] = [await t.account(), await t.account()];
    await t.report(a, b);
    expect((await ban(services(), "s1", b.id, { reason: "rules" })).answer).toBe("done");
    expect((await lift(services(), "s1", b.id)).answer).toBe("done");
    expect((await ban(services(), "s1", b.id, { reason: "rules" })).answer).toBe("done");
    const out = await play(["2", "1", "lift", "b", "q"]);
    expect(out).toContain("Done.");
    expect((await t.sql("SELECT status FROM accounts WHERE id = $1", [b.id]))[0]?.status).toBe("active");
  });

  it("551 expected-no-until (loseEnd): mismatched expected.until returns changed", async () => {
    const b = await t.account();
    const until = new Date(Date.now() + 86_400_000);
    expect((await suspend(services(), "s1", b.id, { reason: "rules", until })).answer).toBe("done");
    const cur = await readAccountConfirm(t.pool, staff, b.id);
    if (cur.answer !== "shown") throw new Error("expected shown");
    const stale: ExpectedAccount = {
      accountId: cur.view.accountId, status: "suspended", reason: "rules",
      until: new Date(until.getTime() + 60_000), deletedByPerson: false, barLogN: cur.view.barLogN,
    };
    expect((await lift(services(), "s1", b.id, stale)).answer).toBe("changed");
    expect((await t.sql("SELECT status FROM accounts WHERE id = $1", [b.id]))[0]?.status).toBe("suspended");
  });

  it("551 confirm-never-newer / newer-unsaid-in-bar / lift-newer-unsaid / end-unsaid-in-bar", async () => {
    const phone = randomUUID();
    const [a, old, newer] = [await t.account(), await t.account(phone, "closed"), await t.account(phone)];
    const until = new Date(Date.now() + 86_400_000);
    await t.report(a, old);
    expect((await suspend(services(), "s1", newer.id, { reason: "rules", until })).answer).toBe("done");
    const cur = await readAccountConfirm(t.pool, staff, old.id);
    if (cur.answer !== "shown") throw new Error("expected shown");
    expect(cur.view.newerAccount).toBe(true);
    const barOut = await play(["1", "1", "x", "1", "no", "b", "b", "q"]);
    expect(barOut).toContain("This is a newer account of the same phone.");
    expect(barOut).toContain("Current end:");
    const liftOut = await play(["2", "1", "no", "b", "q"]);
    expect(liftOut).toContain("Current end:");
    const [a2, old2, newer2] = [await t.account(), await t.account(randomUUID(), "closed"), await t.account()];
    await t.sql("UPDATE accounts SET line_id = (SELECT line_id FROM accounts WHERE id = $1) WHERE id = $2", [old2.id, newer2.id]);
    await t.report(a2, old2);
    expect((await suspend(services(), "s1", newer2.id, { reason: "rules", until })).answer).toBe("done");
    const directLift = await import("./decisions.js").then((m) =>
      m.liftFrom({
        pool: t.pool, reader: staff, adultsOnly: false, act: decisionsOn(t.pool, "s1"),
        terminal: {
          width: () => 80, clear: () => {}, print: (l) => captured.push(...l),
          ask: async () => "no",
        },
      }, { accountId: old2.id, handle: null, status: "suspended", until, reason: "rules",
        own: false, deletedByPerson: false, reports: 1, reporterBlocked: false }));
    expect(directLift).toEqual(["Nothing was done."]);
    expect(captured.join("\n")).toContain("This is a newer account of the same phone.");
  });
  const captured: string[] = [];

  it("551 ship-latest-end: picks the friendship that ended latest by LEAST(closed_at, asked_at, removed_at)", async () => {
    const phone = randomUUID();
    const [a, b, b2] = [await t.account(), await t.account(phone, "closed"), await t.account(phone, "closed")];
    // Third living account on the phone so neither b nor b2 wins the living-account tiebreaker first.
    await t.account(phone);
    // b was erased 5 days ago and closed 1 hour ago (removed_at NULL): effective end is LEAST = 5 days ago.
    await t.sql("UPDATE accounts SET closed_at = now() - interval '1 hour' WHERE id = $1", [b.id]);
    await t.sql("INSERT INTO account_erasures (account_id, asked_at, due_at) VALUES ($1, now() - interval '5 days', now() + interval '25 days')", [b.id]);
    await t.sql(`INSERT INTO friendships (id, account_a, account_b, since, removed_at)
      VALUES ($1, $2, $3, now() - interval '10 days', NULL)`,
      [`fr_${randomUUID()}`, a.id < b.id ? a.id : b.id, a.id < b.id ? b.id : a.id]);
    // b2's friendship was removed 1 day ago: newer than 5 days ago (LEAST), older than 1 hour ago (GREATEST).
    const later = new Date(Date.now() - 86_400_000);
    await t.sql(`INSERT INTO friendships (id, account_a, account_b, since, removed_at)
      VALUES ($1, $2, $3, now() - interval '4 days', $4)`,
      [`fr_${randomUUID()}`, a.id < b2.id ? a.id : b2.id, a.id < b2.id ? b2.id : a.id, later]);
    const id = await t.report(a, b);
    const view = await readReport(t.pool, staff, id, { confirmed: true });
    if (view.answer !== "shown") throw new Error("expected shown");
    expect((view.view.friendship as Friendship | null)?.until?.getTime()).toBeCloseTo(later.getTime(), -3);
  });

  it("479: confirmation screen prints the exact person-reads line for suspend and ban", async () => {
    const [a, b] = [await t.account(), await t.account()];
    await t.report(a, b);
    const suspendOut = await play(["1", "1", "s", "2", "no", "b", "b", "q"]);
    const sConfirm = suspendOut.slice(suspendOut.lastIndexOf("Suspend this person"));
    expect(sConfirm).toContain(`The person reads: ${PERSON_READS.suspend.harassment}`);
    const banOut = await play(["1", "1", "x", "1", "no", "b", "b", "q"]);
    const bConfirm = banOut.slice(banOut.lastIndexOf("Ban this person"));
    expect(bConfirm).toContain(`The person reads: ${PERSON_READS.ban.rules}`);
  });

  it("491: end judged AFTER writeStaffLog rolls back both status and staff_log row", async () => {
    const b = await t.account();
    const end = new Date(Date.now() + 60_000);
    let logged = false;
    const pool = {
      connect: async () => {
        const c = await t.pool.connect();
        return Object.create(c, {
          release: { value: (...args: unknown[]) => c.release(...(args as [])) },
          query: {
            value: async (q: string, ...args: unknown[]) => {
              if (typeof q === "string" && q.includes("INSERT INTO staff_log")) {
                logged = true;
                return c.query(q, ...(args as []));
              }
              if (logged && typeof q === "string" && q.includes("SELECT clock_timestamp()")) {
                return { rows: [{ now: new Date(end.getTime() + 1_000) }] };
              }
              return c.query(q, ...(args as []));
            },
          },
        });
      },
    } as unknown as typeof t.pool;
    expect((await suspend({ pool, delivery: new Delivery(undefined) }, "s1", b.id, { reason: "rules", until: end })).answer)
      .toBe("bad_end");
    expect(logged).toBe(true);
    expect((await t.sql("SELECT status FROM accounts WHERE id = $1", [b.id]))[0]?.status).toBe("active");
    expect((await t.sql("SELECT 1 FROM staff_log WHERE account_id = $1 AND action = 'suspend'", [b.id]))).toHaveLength(0);
  });

  it("662: closeForPerson notifies ENDED_CHANNEL with decided immediately", async () => {
    const b = await t.account();
    const listener = await t.pool.connect();
    const notes: string[] = [];
    listener.on("notification", (m) => { if (m.channel === ENDED_CHANNEL && m.payload) notes.push(m.payload); });
    try {
      await listener.query(`LISTEN ${ENDED_CHANNEL}`);
      const res = await closeForPerson({
        pool: t.pool, config: {} as never, delivery: new Delivery(undefined),
      } as never, "s1", b.id);
      expect(res.answer).toBe("done");
      await new Promise((r) => setTimeout(r, 100));
      expect(notes).toContain("decided");
    } finally {
      await listener.query(`UNLISTEN ${ENDED_CHANNEL}`).catch(() => {});
      listener.release();
    }
  });
});

describe.skipIf(skipDbTests)("T-053 K3h: 661 linked code racing ordinary code on same phone", { timeout: 60_000 }, () => {
  it("661: never answers 409 handle taken when ordinary code wins on the same phone", async () => {
    const suite = await isolatedDatabase();
    const config = { ...suite.config, INVITATION_REQUIRED: true, CALL_RING_TIMEOUT_SECONDS: 60 };
    const mk = (n: number) => createAppPool(config.DATABASE_URL, n);
    const pools = { foreground: mk(6), maintenance: mk(2), delivery: mk(3), preAuth: mk(2) };
    const svcPool = mk(4);
    const svc = { pool: svcPool, config, delivery: new Delivery(undefined) } as never;
    const app = buildApp({ pools, config, redisPrefix: suite.redisPrefix, maintenance: false, media: idleMedia });
    const base = await app.listen({ host: "127.0.0.1", port: 0 });
    const sha = (x: string) => createHash("sha256").update(x).digest("hex");
    const reg = async (code: string, installId: string, handle: string) => {
      const res = await fetch(`${base}/v1/accounts`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Invitation-Code": code },
        body: JSON.stringify({ handle, installId, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true }),
      });
      return { status: res.status, body: await res.json() };
    };
    try {
      const c0 = await makeInvitation(svc, "s1", { after: "nobody", days: 14 });
      if (c0.answer !== "done") throw new Error("code failed");
      const first = await reg(c0.code, randomUUID(), "coral_a");
      expect(first.status).toBe(201);
      expect((await closeForPerson(svc, "s1", first.body.accountId)).answer).toBe("done");
      const linked = await makeInvitation(svc, "s1", { after: first.body.accountId, days: 14 });
      const ordinary = await makeInvitation(svc, "s1", { after: "nobody", days: 14 });
      if (linked.answer !== "done" || ordinary.answer !== "done") throw new Error("codes failed");
      const phone = randomUUID();
      const db = await suite.pool.connect();
      let both: Promise<Array<{ status: number; body: unknown }>>;
      try {
        await db.query("BEGIN");
        await db.query("LOCK TABLE invitations IN SHARE MODE");
        await lockAccountForStatus(db, first.body.accountId);
        both = Promise.all([reg(linked.code, phone, "coral_b"), reg(ordinary.code, phone, "coral_c")]);
        for (let i = 0; i < 60; i++) {
          const r = await suite.pool.query(
            "SELECT pid FROM pg_stat_activity WHERE datname = current_database() AND $1 = ANY(pg_blocking_pids(pid))",
            [(db as unknown as { processID: number }).processID]);
          if (r.rows.length >= 2) break;
          await new Promise((res) => setTimeout(res, 15));
        }
        await db.query("COMMIT");
      } finally {
        await db.query("ROLLBACK");
        db.release();
      }
      const statuses = (await both).map((r) => r.status);
      expect(statuses).toContain(201);
      expect(statuses).not.toContain(409);
      const count = await suite.pool.query("SELECT id FROM accounts WHERE install_hash = $1", [sha(phone)]);
      expect(count.rows).toHaveLength(1);
    } finally {
      await app.close();
      await svcPool.end();
      for (const p of Object.values(pools)) if (!p.ended) await p.end();
      await suite.close();
    }
  });
});
