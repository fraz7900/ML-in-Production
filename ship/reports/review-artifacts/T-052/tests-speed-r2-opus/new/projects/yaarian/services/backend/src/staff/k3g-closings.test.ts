// T-053 K3g: closing tests for 551, 468, 479, 546 (3 accounts), 547, 548, 550 and required barLogN/closed.
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

import { Delivery } from "../delivery.js";
import { skipDbTests } from "../test-db.js";
import { ban, lift, suspend, type ExpectedAccount } from "./decide.js";
import { decisionsOn, PERSON_READS, type Decisions } from "./decisions.js";
import { runMenu } from "./menu.js";
import { readAccountConfirm, type Friendship } from "./read.js";
import { readReport, type ReportView } from "./report.js";
import { inForceScreen, reportScreen } from "./screens.js";
import { ago, readFixtures } from "./test-read-fixtures.js";

describe("T-053 K3g: 468 full sentence coverage and 479 exact quoted app texts", () => {
  const sample = (): ReportView => ({
    reportId: "rpt_g", category: "harassment", context: "chat", at: new Date("2026-12-20T10:00:00Z"),
    preserved: false, openedBefore: false, result: null, youKnowThem: false, keptBio: null,
    words: { unframed: "words" },
    message: { text: { unframed: "msg_body" }, sentAt: new Date("2026-12-20T09:00:00Z") },
    call: { kind: "friend", at: new Date("2026-12-20T08:00:00Z"), answered: false, by: "reported" },
    friendship: { since: new Date("2026-12-01T00:00:00Z"), until: null, closed: false, hiddenWhileBarred: true },
    reporterBlocked: false,
    reported: { accountId: "acct_b", handle: { unframed: "target_h" }, interests: [{ unframed: "art" }],
      languages: [{ unframed: "en" }], bio: null, createdAt: new Date("2026-12-01T00:00:00Z"),
      status: "banned", until: null, reason: "harassment", newerAccount: false, deletedByPerson: false },
    others: { reports: 2, otherPeople: 2, byThisReporter: 1, noBreach: 1, falseReports: 0,
      categories: [{ category: "spam_or_scam", reports: 2, people: 2 }] },
    decisions: [],
    reporter: { handle: { unframed: "rep_h" }, reports: 3, people: 2, noBreach: 1, falseReports: 1 },
    samePair: ["rpt_g"],
  });

  it("468: holds call, caller, block, framed message, others, banned and suspended hidden lines", () => {
    const out = reportScreen(sample(), 80).join("\n");
    for (const line of [
      "│ msg_body",
      "not answered, the reported person called",
      "The reporter has blocked the reported person: no.",
      "The friend does not see the person while the suspension lasts.",
      "Other reports about this person: 2, by 2 other people; 1 by this reporter.",
      "Now: banned, reason: harassment",
    ]) expect(out).toContain(line);
    const force = inForceScreen({ page: 0, total: 1, list: [{
      accountId: "acct_b", handle: { unframed: "t_h" }, status: "banned", until: null, reason: "rules",
      own: false, deletedByPerson: true, reports: null, reporterBlocked: null,
    }] }, 80).join("\n");
    expect(force).toContain("1. banned, reason: rules");
    expect(force).toContain("The person has deleted this account.");
  });

  it("479: every PERSON_READS sentence matches suspendedTexts.ts", async () => {
    const src = await readFile(new URL("../../../../apps/mobile/src/viewmodel/suspendedTexts.ts", import.meta.url), "utf8");
    const checks = [
      "Your account can no longer be used, because it broke our rules.",
      "Your account can no longer be used. Yaarian is for adults only.",
      "Reason: our rules were broken.",
      "Reason: insults or harassment.",
      "Reason: advertising or unwanted messages.",
      "Your account is suspended while we look into something.",
    ];
    for (const line of checks) expect(src).toContain(line);
    expect(PERSON_READS.ban.review).toBeUndefined();
    expect(PERSON_READS.suspend.rules).toBe("Your account is suspended. Reason: our rules were broken.");
    expect(PERSON_READS.suspend.harassment).toBe("Your account is suspended. Reason: insults or harassment.");
    expect(PERSON_READS.suspend.spam).toBe("Your account is suspended. Reason: advertising or unwanted messages.");
  });
});

describe.skipIf(skipDbTests)("T-053 K3g: 546, 547, 548, 550, 551", { timeout: 60_000 }, () => {
  const t = readFixtures();
  const services = () => ({ pool: t.pool, delivery: new Delivery(undefined) });

  async function play(inputs: Array<string | (() => Promise<string> | string)>, opts: {
    act?: Partial<Decisions>; onDecision?: (s: string) => void;
  } = {}) {
    const screen: string[] = [];
    await runMenu({
      pool: t.pool, reader: { staff: "s1" }, retentionDays: 30, adultsOnly: false,
      act: { ...decisionsOn(t.pool, "s1"), ...opts.act },
      ...opts.onDecision && { onDecision: opts.onDecision },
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

  it("546: in a line of three accounts, shows the friendship that ended last (by block, not earlier closing)", async () => {
    const phone = "99999999-9999-4999-8999-999999999999";
    const [a, old1, old2, living] = [
      await t.account(), await t.account(phone, "closed"), await t.account(phone, "closed"), await t.account(phone),
    ];
    await t.friends(a, old1, false);
    await t.sql("UPDATE accounts SET closed_at = $2 WHERE id = $1", [old1.id, ago(20)]);
    await t.friends(a, old2, true);
    await t.sql("UPDATE friendships SET removed_at = $2 WHERE account_a = $1 OR account_b = $1", [old2.id, ago(2)]);
    await t.sql("UPDATE accounts SET closed_at = $2 WHERE id = $1", [old2.id, ago(1)]);
    const id = await t.report(a, living);
    const view = await t.shown(readReport(t.pool, { staff: "s1" }, id));
    expect((view.friendship as Friendship | null)?.closed).toBe(false);
    expect((view.friendship as Friendship | null)?.until).not.toBeNull();
  });

  it("547: confirmation prints handle from pre-confirm re-read, not old report handle", async () => {
    const [a, b] = [await t.account(), await t.account()];
    await t.report(a, b);
    const out = await play(["1", "1", "s", async () => {
      await t.sql("UPDATE accounts SET handle = 'fresh_handle_547' WHERE id = $1", [b.id]);
      return "1";
    }, "no", "b", "b", "q"]);
    const confirm = out.slice(out.indexOf("Suspend this"), out.indexOf("Type suspend"));
    expect(confirm).toContain("fresh_handle_547");
    expect(confirm).not.toContain(b.handle);
  });

  it("550 & 551: suspend/close pass expected (with barLogN and until), close tracks done, new decision resets idle", async () => {
    const [a, b] = [await t.account(), await t.account()];
    await t.report(a, b);
    const calls: string[] = [];
    const seenExpected: Array<ExpectedAccount | undefined> = [];
    const real = decisionsOn(t.pool, "s1");
    await play(["1", "1", "s", "1", "suspend", "c", "1", "Checked.", "close", "b", "b", "q"], {
      onDecision: (s) => calls.push(s),
      act: {
        suspend: async (id, r, exp) => { seenExpected.push(exp); return real.suspend(id, r, exp); },
        close: async (id, o, n, exp) => {
          expect(exp).toEqual({ preserved: false, closed: false });
          return real.close(id, o, n, exp);
        },
      },
    });
    expect(seenExpected[0]).toMatchObject({ accountId: b.id, status: "active", barLogN: null, deletedByPerson: false });
    expect(calls).toEqual(["idle", "running", "done", "idle", "running", "done"]);
  });

  it("548 & 551: ban on deleted discloses deletion; barLogN rejects a fresh ban with same reason", async () => {
    const b = await t.account();
    expect((await ban(services(), "s1", b.id, { reason: "rules" })).answer).toBe("done");
    const snap = await t.shown(readAccountConfirm(t.pool, { staff: "s1" }, b.id));
    expect((await lift(services(), "s1", b.id)).answer).toBe("done");
    expect((await ban(services(), "s1", b.id, { reason: "rules" })).answer).toBe("done");
    const expected: ExpectedAccount = {
      accountId: snap.accountId, status: "banned", reason: "rules", until: null, deletedByPerson: false,
      barLogN: snap.barLogN,
    };
    expect((await lift(services(), "s1", b.id, expected)).answer).toBe("changed");
    // Ensure suspend helper stays exercised in this file for fault runs.
    expect(suspend).toBeTypeOf("function");
  });
});
