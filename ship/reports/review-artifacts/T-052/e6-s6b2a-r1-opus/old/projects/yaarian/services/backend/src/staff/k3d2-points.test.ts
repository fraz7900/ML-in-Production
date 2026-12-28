// T-053 K3d2: small points, 483 log rule, 479 quoted app texts, 468 sentence table, 484 and 491.
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

import { Delivery } from "../delivery.js";
import { skipDbTests } from "../test-db.js";
import { ban, lift, suspend, type ExpectedAccount } from "./decide.js";
import { decisionsOn, PERSON_READS, reportChoices } from "./decisions.js";
import { runMenu } from "./menu.js";
import { PAGE_SIZE, readAccountConfirm, stateNow } from "./read.js";
import type { ReportView } from "./report.js";
import { inForceScreen, listScreen, reportScreen } from "./screens.js";
import { readFixtures } from "./test-read-fixtures.js";

const RULES = { reason: "rules" as const, until: "until_lifted" as const };
const PHONE = "77777777-7777-4777-8777-777777777777";

describe("T-053 K3d2: 479 quoted app texts and 491 end check order", () => {
  it("quotes suspendedTexts.ts verbatim for every reason", async () => {
    const appText = await readFile(new URL("../../../../apps/mobile/src/viewmodel/suspendedTexts.ts", import.meta.url), "utf8");
    const sentences = [
      PERSON_READS.ban.rules!,
      PERSON_READS.ban.adults_only!,
      "Reason: our rules were broken.",
      "Reason: insults or harassment.",
      "Reason: advertising or unwanted messages.",
      PERSON_READS.suspend.review!,
    ];
    for (const sentence of sentences) expect(appText).toContain(sentence);
  });

  it("491: judges suspension end again after writeStaffLog in decide.ts", async () => {
    const source = await readFile(new URL("./decide.ts", import.meta.url), "utf8");
    const logAt = source.indexOf('action: "suspend"');
    const checkAt = source.indexOf("throw new EndPassed()", logAt);
    expect(logAt).toBeGreaterThan(-1);
    expect(checkAt).toBeGreaterThan(logAt);
  });
});

describe("T-053 K3d2: 465 narrow window and 468 sentence table", () => {
  const baseView = (): ReportView => ({
    reportId: "rpt_1", category: "harassment", context: "chat", at: new Date("2026-12-20T10:00:00Z"),
    preserved: true, openedBefore: false,
    result: { outcome: "no_breach", by: "s1", at: new Date("2026-12-20T11:00:00Z"), note: { unframed: "note text" } },
    youKnowThem: false, words: { unframed: "secret words" },
    message: { text: { unframed: "bad msg" }, sentAt: new Date("2026-12-20T09:00:00Z") },
    call: { kind: "friend", at: new Date("2026-12-20T08:00:00Z"), answered: true, by: "reporter" },
    friendship: { since: new Date("2026-12-01T00:00:00Z"), until: null, closed: false, hiddenWhileBarred: false },
    keptBio: null, reporterBlocked: true,
    reported: { bio: null, accountId: "acct_b",handle: { unframed: "target_name" }, interests: [{ unframed: "chess" }],
      languages: [{ unframed: "en" }], createdAt: new Date("2026-12-01T00:00:00Z"), status: "suspended",
      until: null, reason: "adults_only", newerAccount: true, deletedByPerson: true },
    others: { reports: 1, otherPeople: 1, byThisReporter: 0, noBreach: 0, falseReports: 1,
      categories: [{ category: "other", reports: 1, people: 1 }] },
    decisions: [{ at: new Date("2026-12-10T00:00:00Z"), action: "suspend", reason: "adults_only", until: null }],
    reporter: { handle: { unframed: "reporter_name" }, reports: 1, people: 1, noBreach: 0, falseReports: 0 },
    samePair: [],
  });

  it("465: refuses to print people's words below 24 columns", () => {
    const narrowReport = reportScreen(baseView(), 18).join("\n");
    expect(narrowReport).toContain("under 24 columns");
    expect(narrowReport).not.toMatch(/secret words|target_name|reporter_name|bad msg/);
    const narrowForce = inForceScreen({ page: 0, total: 1, list: [{
      accountId: "acct_b", handle: { unframed: "target_name" }, status: "banned", until: null, reason: "rules",
      own: false, deletedByPerson: false, reports: 1, reporterBlocked: true,
    }] }, 18).join("\n");
    expect(narrowForce).toContain("under 24 columns");
    expect(narrowForce).not.toContain("target_name");
  });

  it.each([
    ["closed account", (v: ReportView) => { v.reported.handle = null; },
      "This account is closed. If the person has registered again, that is not seen here."],
    ["reported account details", () => {}, "Interests and languages of the reported account:"],
    ["reported account age", () => {}, "Reported account made:"],
    ["no underscore in reason", () => {}, "reason: adults only"],
    ["singular other person", () => {}, "by 1 other person;"],
    ["singular category person", () => {}, "other: 1 by 1 person"],
    ["singular reporter person", () => {}, "1 about 1 person;"],
    ["newer account line", () => {}, "This person has a newer account."],
    ["deleted line", () => {}, "The person has deleted this account."],
    ["preserved tag", () => {}, ", preserved"],
  ])("466, 467, 468: reportScreen contains expected sentence for %s", (_name, mutate, expected) => {
    const view = baseView();
    mutate(view);
    expect(reportScreen(view, 80).join("\n")).toContain(expected);
  });

  it("468, 484: listScreen and reportChoices hold key invariants", () => {
    const list = listScreen({ page: 0, reports: 2, lines: 1, aboutYou: { reports: 1, keptUntil: null },
      list: [{ reportId: "rpt_1", category: "other", context: "profile", at: new Date(), urgent: false,
        unopened: 1, preserved: true, count: 2 }] }, 30).join("\n");
    expect(list).toContain("2 reports by one person about one other");
    expect(list).toContain("Reports about you: 1.");
    const banned = baseView();
    banned.reported.status = "banned";
    expect(reportChoices(banned).map((c) => c.word)).not.toContain("ban");
    expect(reportChoices(baseView()).map((c) => c.word)).not.toContain("suspend");
  });
});

describe.skipIf(skipDbTests)("T-053 K3d2: 462, 463, 464, 476 matrix, 479, 483, 484", { timeout: 60_000 }, () => {
  const t = readFixtures();
  const services = () => ({ pool: t.pool, delivery: new Delivery(undefined) });

  async function stand(answers: string[], reader = { staff: "s1" } as { staff: string; account?: string }) {
    const printed: string[] = [];
    await runMenu({ pool: t.pool, reader, retentionDays: 30, adultsOnly: false, act: decisionsOn(t.pool, "s1"),
      terminal: { width: () => 80, print: (lines) => printed.push(...lines), clear: () => {},
        ask: async (p) => { printed.push(p); return answers.shift() ?? "q"; } } });
    return printed.join("\n");
  }

  it("462: stops at the last page for open reports and in force", async () => {
    const b = await t.account();
    for (let i = 0; i < PAGE_SIZE + 1; i++) await t.report(await t.account(), b);
    const out = await stand(["1", "n", "n", "n", "b", "q"]);
    const heads = out.split("\n").filter((line) => line.startsWith("Open reports:"));
    expect(heads.at(-1)).toContain("Page 2.");
    for (let i = 0; i < PAGE_SIZE + 1; i++) await suspend(services(), "s1", (await t.account()).id, RULES);
    const force = await stand(["2", "n", "n", "b", "q"]);
    const fHeads = force.split("\n").filter((line) => line.startsWith("In force now:"));
    expect(fHeads.at(-1)).toContain("Page 2.");
  });

  it("463: opens both reports of a flood line without closing the first", async () => {
    const [a, b] = [await t.account(), await t.account()];
    await t.report(a, b, { category: "spam_or_scam", text: "first words" });
    await t.report(a, b, { category: "harassment", text: "second words" });
    const out = await stand(["1", "1", "m", "b", "b", "q"]);
    expect(out).toContain("first words");
    expect(out).toContain("second words");
  });

  it("464: says reader's account is gone and to start the command again", async () => {
    const reader = await t.account();
    await t.sql("UPDATE accounts SET status = 'closed', closed_at = now(), line_id = COALESCE(line_id, gen_random_uuid()), install_hash = NULL WHERE id = $1", [reader.id]);
    const out = await stand(["1", "q"], { staff: "s1", account: reader.id });
    expect(out).toContain("Start the command again.");
    expect(out).not.toContain("The database did not answer");
  });

  it("479: ban does not offer review", async () => {
    const [a, b] = [await t.account(), await t.account()];
    await t.report(a, b);
    const out = await stand(["1", "1", "x", "9", "b", "b", "q"]);
    expect(out).not.toContain("4 review");
    expect(out).toContain("The person reads: Your account can no longer be used, because it broke our rules.");
  });

  it("483: one act writes only open_report and the act, no extra list or second open_report", async () => {
    const [a, b] = [await t.account(), await t.account()];
    await t.report(a, b);
    await stand(["1", "1", "s", "1", "suspend", "b", "b", "q"]);
    const actions = (await t.lines()).map((l) => l.action).filter((x) => x !== "list");
    expect(actions).toEqual(["open_report", "suspend"]);
    const listsBefore = (await t.lines()).filter((l) => l.action === "list").length;
    await stateNow(t.pool, { staff: "s1" }, { accountId: b.id });
    expect((await t.lines()).filter((l) => l.action === "list").length).toBe(listsBefore);
  });

  it("484: stateNow reports the standing of the living account of the phone", async () => {
    const old = await t.account(PHONE, "closed");
    const newer = await t.account(PHONE);
    await suspend(services(), "s1", newer.id, RULES);
    const now = await stateNow(t.pool, { staff: "s1" }, { accountId: old.id });
    expect(now).toEqual({ answer: "shown", view: { status: "suspended" } });
  });

  it("476 matrix: refuses with changed when any of accountId, status, reason or deletedByPerson differs", async () => {
    const b = await t.account();
    await suspend(services(), "s1", b.id, RULES);
    const snap = (await t.shown(readAccountConfirm(t.pool, { staff: "s1" }, b.id)));
    const expected: ExpectedAccount = {
      accountId: snap.accountId, status: "suspended", reason: "rules", until: null, deletedByPerson: false,
      barLogN: snap.barLogN,
    };
    expect((await lift(services(), "s1", b.id, { ...expected, accountId: "acct_other" })).answer).toBe("changed");
    expect((await lift(services(), "s1", b.id, { ...expected, status: "banned" })).answer).toBe("changed");
    expect((await lift(services(), "s1", b.id, { ...expected, reason: "spam" })).answer).toBe("changed");
    expect((await lift(services(), "s1", b.id, { ...expected, deletedByPerson: true })).answer).toBe("changed");
    expect((await ban(services(), "s1", b.id, { reason: "rules", expected: { ...expected, reason: "harassment" } })).answer)
      .toBe("changed");
  });
});
