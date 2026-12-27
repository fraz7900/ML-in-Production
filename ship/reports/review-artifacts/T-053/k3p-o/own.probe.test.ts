// My own probes. Every notice x every way to a confirmation page x screen cleared or not; every way out of the lost phone.
import { afterAll, beforeAll, expect, it } from "vitest";

import { decisionsOn } from "@src/staff/decisions.js";
import { runMenu } from "@src/staff/menu.js";
import { QuestionResized } from "@src/staff/terminal.js";

import { kit, say, type Kit, type Person } from "./c2/kit.js";

let k: Kit;
const p: Record<string, Person> = {};
beforeAll(async () => {
  k = await kit();
  for (const name of ["me", "living", "shut", "suspended", "banned", "old1", "old2", "old3"]) p[name] = await k.people.person();
  const s2 = decisionsOn(k.command, "s2");
  await s2.closeAccount(p.shut!.accountId);
  await s2.suspend(p.suspended!.accountId, "rules");
  await s2.ban(p.banned!.accountId, "rules");
  for (const [name, bar] of [["old1", ""], ["old2", "suspend"], ["old3", "ban"]] as const) {
    await s2.closeAccount(p[name]!.accountId);
    const made = await s2.invite(p[name]!.accountId, 14);
    if (made.answer !== "done") throw new Error(made.answer);
    const next = await k.joined(made.code);
    if (bar) expect((await s2[bar](next.accountId, "rules")).answer).toBe("done");
  }
});
afterAll(async () => { await k?.close(); });

const CODE = { answer: "done", code: "ABCDEFGHJKLMNPQR" };
// How a notice comes to be: what is typed, and what the decisions answer.
const NOTICES: Record<string, { keys: () => string[]; close?: string; invite: unknown }> = {
  plain: { keys: () => ["3", "no", "new", ""], invite: CODE },
  "plain unsure": { keys: () => ["3", "no", "new"], invite: { answer: "unsure" } },
  linked: { keys: () => ["4", p.shut!.handle, "code", ""], invite: CODE },
  "closed + code": { keys: () => ["4", p.living!.handle, "close", ""], close: "done", invite: CODE },
  "closing unsure": { keys: () => ["4", p.living!.handle, "close"], close: "unsure", invite: CODE },
  ...Object.fromEntries(["unsure", "busy", "not_stored", "changed", "not_found", "barred", "still_living"].map((answer) =>
    [`closed, code ${answer}`, { keys: () => ["4", p.living!.handle, "close"], close: "done", invite: { answer } }])),
};
const sentences = (text: string) => text.split(/(?<=[.])\s+/).filter(Boolean);
const count = (text: string, one: string) => text.split(one).length - 1;
interface Step { type: string | Error; wipe?: boolean; width?: number; offline?: boolean }

async function sit(first: { keys: () => string[]; close?: string; invite: unknown }, after: Step[]) {
  const pages: string[] = [""];
  let width = 200;
  let offline = false;
  const steps: Step[] = [...first.keys().map((type) => ({ type })), ...after];
  const from = first.keys().length;
  let asked = 0;
  let start = 0;
  const pool = { connect: async () => { if (offline) throw new Error("offline"); return k.command.connect(); } } as never;
  await runMenu({ pool, reader: { staff: "s1", account: p.me!.accountId }, retentionDays: 30, adultsOnly: false, invitationRequired: true,
    act: { ...decisionsOn(pool, "s1"), invite: async () => first.invite, closeAccount: async () => ({ answer: first.close }) } as never,
    terminal: { width: () => width, print: (lines) => { pages[pages.length - 1] += lines.join("\n") + "\n"; }, clear: () => { pages.push(""); },
      ask: async (prompt) => {
        if (asked++ === from) start = pages.length - 1;
        pages[pages.length - 1] += prompt + "\n";
        const step = steps.shift();
        if (!step) throw new Error(`asked once more: ${prompt}\n${pages.at(-1)}`);
        if (step.width !== undefined) width = step.width;
        if (step.offline !== undefined) offline = step.offline;
        if (step.wipe) pages.push("Press Enter to read the page again.\n");
        if (step.type instanceof Error) throw step.type;
        return step.type;
      } } });
  expect(steps).toHaveLength(0);
  return pages.slice(start);
}
const noticeOf = (menu: string) => menu.split("\n")[0]!;

it("A. each confirmation page carries every kept sentence once, cleared on the way or not", async () => {
  const wrong: string[] = [];
  let seen = 0;
  for (const [name, first] of Object.entries(NOTICES)) for (const enter of [false, true]) for (const wipe of [false, true])
    for (const [page, keys] of Object.entries({
      "Type close": [["4", p.living!.handle], ["3", "yes", p.living!.handle]],
      "Type code": [["4", p.shut!.handle], ["3", "yes", p.shut!.handle]],
      "Type new": [["3", "no"]],
    })) for (const way of keys) {
      const typed: Step[] = [...enter ? [{ type: "" }] : [], ...way.map((type, i) => ({ type, wipe: wipe && i === way.length - 1 }))];
      const out = await sit(first, [...typed, { type: "cancel" }, { type: "" }, { type: "q" }]);
      const kept = sentences(noticeOf((await sit(first, [{ type: "" }, { type: "q" }]))[1]!));
      const once = sentences(noticeOf(out[0]!)).filter((one) => !kept.includes(one));
      const at = out.findIndex((one) => one.includes(`${page} to do it`));
      const text = out[at]!;
      const label = `${name}/${page}/${way.length}/${enter ? "Enter" : "at once"}/${wipe ? "cleared" : "not cleared"}`;
      seen++;
      if (!kept.length) wrong.push(`${label}: no notice at all`);
      for (const one of kept) if (count(text, one) !== 1) wrong.push(`${label}: ${count(text, one)} x ${one}`);
      for (const one of once) if (count(text, one) > 1) wrong.push(`${label}: twice, seen only once ${one}`);
      const back = out.slice(at + 1).map((one) => kept.map((line) => count(noticeOf(one), line)));
      const want = page === "Type new" ? 1 : 0;
      if (back.flat().some((n) => n !== want)) wrong.push(`${label}: after going back ${JSON.stringify(back)}`);
    }
  say("A", { seen, wrong });
  expect(seen).toBe(12 * 2 * 2 * 5);
  expect(wrong).toEqual([]);
});

it("B. every way out of the lost phone: the decision was seen before, once on a page, never twice", async () => {
  const WAYS: Record<string, { steps: Step[]; then: number; says: string }> = {
    own: { steps: [{ type: p.me!.handle }], then: 0, says: "your own account" },
    suspended: { steps: [{ type: p.suspended!.handle }], then: 0, says: "is suspended" },
    banned: { steps: [{ type: p.banned!.handle }], then: 0, says: "is banned" },
    newer: { steps: [{ type: p.old1!.handle }], then: 0, says: "newer living account" },
    "newer suspended": { steps: [{ type: p.old2!.handle }], then: 0, says: "newer account that is suspended" },
    "newer banned": { steps: [{ type: p.old3!.handle }], then: 0, says: "newer account that is banned" },
    nobody: { steps: [{ type: "nobody_here" }], then: 1, says: "No account has that handle." },
    empty: { steps: [{ type: "" }], then: 1, says: "q leave" },
    "lookup fails": { steps: [{ type: p.living!.handle, offline: true }], then: 1, says: "could not be read" },
    "narrow before the page": { steps: [{ type: p.living!.handle, width: 18 }], then: 0, says: "too narrow" },
    "narrow after typing": { steps: [{ type: p.living!.handle }, { type: "close", width: 18 }], then: 0, says: "too narrow" },
    "resized at the page": { steps: [{ type: p.living!.handle }, { type: new QuestionResized() }], then: 0, says: "Nothing was done." },
    "go back": { steps: [{ type: p.living!.handle }, { type: "no" }], then: 0, says: "Nothing was done." },
  };
  const wrong: string[] = [];
  for (const [name, first] of Object.entries(NOTICES)) for (const [way, { steps, then, says }] of Object.entries(WAYS)) for (const wipe of [false, true]) {
    const out = await sit(first, [{ type: "4" }, ...steps.map((step, i) => ({ ...step, wipe: wipe && i === 0 })), { type: "", width: 200 }, { type: "" }, { type: "q" }]);
    const kept = sentences(noticeOf((await sit(first, [{ type: "" }, { type: "q" }]))[1]!)).filter((one) => one !== "Nothing was done.");
    const label = `${name}/${way}/${wipe ? "cleared" : "not cleared"}`;
    for (const one of kept) if (count(out[0]!, one) !== 1) wrong.push(`${label}: before ${count(out[0]!, one)} x ${one}`);
    for (const page of out) for (const one of kept) if (count(page, one) > 1) wrong.push(`${label}: twice ${one}`);
    const menus = out.slice(1).filter((one) => one.includes("q leave"));
    if (!menus[0]!.includes(says)) wrong.push(`${label}: does not say ${says}: ${menus[0]}`);
    for (const menu of menus) for (const one of kept) if (count(menu, one) !== then) wrong.push(`${label}: after ${count(menu, one)} x ${one}`);
  }
  say("B", wrong);
  expect(wrong).toEqual([]);
});

it("C. a handle nobody has between the decision and the page", async () => {
  const found: Record<string, number[]> = {};
  for (const wipe of [false, true]) {
    const out = await sit(NOTICES.plain!, [{ type: "4" }, { type: "nobody_here" }, { type: "4" }, { type: p.living!.handle, wipe }, { type: "no" }, { type: "q" }]);
    found[wipe ? "cleared" : "not cleared"] = out.filter(Boolean).map((page) => count(page, "A code was made."));
    say(`C ${wipe}`, out);
  }
  say("C", found);
  expect(found["not cleared"]!.at(-2)).toBe(1);
  expect(found.cleared!.at(-2)).toBe(1);
});

it("D. a refusal in the present tense beside a newer page (banned)", async () => {
  const [a, b] = [await k.people.person(), await k.people.person()];
  await k.people.send("POST", "/v1/reports", a, { targetAccountId: b.accountId, context: "profile", category: "other" });
  const s2 = decisionsOn(k.command, "s2");
  const real = decisionsOn(k.command, "s1");
  const answers: (string | (() => Promise<string>))[] = ["1", "1", "s", async () => {
    expect((await s2.ban(b.accountId, "rules")).answer).toBe("done"); return "1";
  }, "suspend", "b", "b", "q"];
  const out = (await k.stand(answers, { act: { suspend: async (...args) => {
    const answer = await real.suspend(...args);
    say("D answer", answer);
    expect((await s2.lift(b.accountId)).answer).toBe("done");
    return answer;
  } } })).join("\n").split("<clear>");
  const page = out.filter((one) => one.includes("Now: ")).at(-1)!;
  say("D", page.split("\n").filter((line) => /^Now: |banned|Nothing was done/.test(line)));
  expect(/^Now: active/m.test(page) && page.includes("The person is banned.")).toBe(false);
});
