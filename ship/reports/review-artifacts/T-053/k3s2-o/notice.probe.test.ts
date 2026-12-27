// 820, 783, 767, 784: which screen says what.
import { randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";

import { decisionsOn } from "@src/staff/decisions.js";
import { readFixtures } from "@src/staff/test-read-fixtures.js";

import { count, notice, play, say, tapped, type Input } from "./kit.js";

const MADE = "A code was made.";
const GONE = "Your account is gone. Nothing could be read. Start the command again.";
const UNREAD = "It could not be read. Nothing is shown.";
const code = ["3", "no", "new", ""];

describe("K3s notices", () => {
  const t = readFixtures();

  // Every way out after a handle that nobody has. `want`: how often the decision stands on each screen after that menu.
  const ways: [string, (h: string, plan: string[], set: (n: number) => void) => Input[], number[]][] = [
    ["Enter twice", () => ["", ""], [1, 1]],
    ["another unknown handle", () => ["4", "nobody2"], [1, 1]],
    ["empty handle", () => ["4", ""], [1, 1]],
    ["3, back", () => ["3", "no", "cancel"], [1, 1, 1]],
    ["3 yes, unknown handle", () => ["3", "yes", "nobody2"], [1, 1, 1]],
    ["3 yes, handle", (h) => ["3", "yes", h, "cancel"], [1, 1, 1, 0]],
    ["list and back", () => ["1", "b"], [1, 0]],
    ["bars and back", () => ["2", "b"], [1, 0]],
    ["list cannot be read, Enter", (_h, plan) => [() => { plan.push("error"); return "1"; }, ""], [1, 1]],
    ["bars busy, Enter", (_h, plan) => [() => { plan.push("busy"); return "2"; }, ""], [1, 1]],
    ["look-up cannot be read, then handle", (h, plan) => ["4", () => { plan.push("error"); return h; }, "4", h, "cancel"], [1, 1, 1, 1, 0]],
    ["look-up, screen cleared", (h) => ["4", (_p, clear) => { clear(); return h; }, "cancel"], [1, 1, 0]],
    ["unknown, screen cleared", (h) => ["4", (_p, clear) => { clear(); return "nobody2"; }, "4", h, "cancel"], [1, 1, 1, 1, 0]],
    ["narrow at 4, wide again, handle", (h, _plan, set) => [() => { set(18); return "4"; }, () => { set(120); return "4"; }, h, "cancel"], [1, 1, 1, 0]],
    ["narrow at 3, wide again, Enter", (_h, _plan, set) => [() => { set(18); return "3"; }, () => { set(120); return ""; }], [1, 1]],
    ["new decision", () => ["3", "no", "new", ""], [1, 1, 0, 1]],
  ];
  it.each(ways)("820 after an unknown handle: %s", async (name, way, want) => {
    const person = await t.account();
    const { pool, plan } = tapped(t.pool);
    let columns = 120;
    const pages = await play(t, [...code, "4", "nobody1", ...way(person.handle, plan, (n) => { columns = n; }), "q"],
      { pool, width: () => columns });
    const after = pages.slice(6);
    say(`820 ${name}`, after.map((page) => `${count(page, MADE)} ${notice(page)}`));
    expect(count(after[0]!, MADE)).toBe(1);
    expect(after[0]).toContain("No account has that handle.");
    expect(after.slice(1).map((page) => count(page, MADE))).toEqual(want);
  });

  it("820: an unknown closing stays through a mistyped handle and is said once", async () => {
    const person = await t.account();
    const pages = await play(t, ["4", person.handle, "close", "4", "nobody1", "4", (_p, clear) => { clear(); return person.handle; }, "no", "q"], {
      act: { closeAccount: async () => ({ answer: "unsure" }) } });
    say("820 unsure", pages.map(notice));
    const line = "It is not known whether it was closed.";
    expect(pages.slice(3).map((page) => count(page, line))).toEqual([1, 1, 1, 1, 1, 0]);
  });

  it.each(["error", "busy", "ok"])("783: a gone reader, the refresh is %s", async (how) => {
    const reader = await t.account(randomUUID(), "closed");
    const { pool, plan, seen } = tapped(t.pool);
    const marks: number[] = [];
    const step = (text: string, next?: string): Input => async () => {
      marks.push(seen.connects, (await t.lines()).length);
      if (next) plan.push(next);
      return text;
    };
    const pages = await play(t, [step(""), step(""), "1", step("", how), step("", how), step("", how), step("q")], { pool, account: reader.id });
    say(`783 ${how}`, { pages: pages.map(notice), marks });
    expect(pages.slice(3).map((page) => count(page, GONE))).toEqual([1, 1, 1, 1]);
  });

  it("783: a hung database at Enter", async () => {
    const reader = await t.account(randomUUID(), "closed");
    const holder = await t.pool.connect();
    let began = 0;
    let took = 0;
    try {
      const pages = await play(t, ["1", async () => {
        await holder.query("BEGIN; LOCK TABLE accounts IN ACCESS EXCLUSIVE MODE");
        began = Date.now();
        return "";
      }, async () => {
        took = Date.now() - began;
        await holder.query("ROLLBACK");
        return "";
      }, "q"], { account: reader.id });
      say("783 hung", { took, pages: pages.map(notice) });
      expect(pages.slice(1).map((page) => count(page, GONE))).toEqual([1, 1, 1]);
      expect(took).toBeLessThan(4000);
    } finally { holder.release(); }
  });

  it("783: a decision before it, the account still gone: does the advice stay?", async () => {
    const line = randomUUID();
    const reader = await t.account(line);
    const pages = await play(t, [...code, async () => {
      await t.sql("UPDATE accounts SET status = 'closed', closed_at = now() WHERE id = $1", [reader.id]);
      return "1";
    }, "", "", "q"], { account: reader.id });
    say("783 with a decision", pages.slice(4).map(notice));
    expect(pages.slice(5).map((page) => [count(page, MADE), count(page, GONE)])).toEqual([[1, 1], [1, 1], [1, 1]]);
  });

  it("783: kept sentences beside the advice stay when it goes", async () => {
    const line = randomUUID();
    const reader = await t.account(line);
    await t.report(await t.account(), await t.account());
    const pages = await play(t, ["1", "1", "p", async () => {
      await t.sql("UPDATE accounts SET status = 'closed', closed_at = now() WHERE id = $1", [reader.id]);
      return "no";
    }, "", async () => { await t.account(line); return ""; }, "", "1", "b", "q"], { account: reader.id });
    say("783 beside", pages.map(notice));
    const menus = pages.slice(4, 8);
    expect(menus.map((page) => [count(page, "Nothing was done."), count(page, GONE)])).toEqual([[1, 1], [1, 1], [1, 0], [1, 0]]);
  });

  // 767: after a decision that says "Nothing was done.", the reads of report and list end in each pair of ways.
  it.each([["error", "error"], ["busy", "busy"], ["error", "busy"], ["busy", "error"]])("767: report %s, list %s", async (first, second) => {
    await t.report(await t.account(), await t.account());
    const { pool, plan } = tapped(t.pool);
    const pages = await play(t, ["1", "1", "p", () => { plan.push(first, second); return "no"; }, "", "q"], { pool });
    const menus = pages.slice(4);
    say(`767 ${first}/${second}`, menus.map(notice));
    const words: Record<string, string> = { error: UNREAD, busy: "Busy. Try again." };
    for (const page of menus) {
      expect(count(page, "Nothing was done.")).toBe(1);
      expect(count(page, words[first]!)).toBe(1);
      expect(count(page, words[second]!)).toBe(1);
      expect(page.indexOf("Nothing was done.")).toBeLessThan(page.indexOf(words[first]!));
      if (first !== second) expect(page.indexOf(words[first]!)).toBeLessThan(page.indexOf(words[second]!));
    }
  });

  it("767: done, then both reads fail, then Enter", async () => {
    await t.report(await t.account(), await t.account());
    const { pool, plan } = tapped(t.pool);
    const pages = await play(t, ["1", "1", "p", "preserve", "", "q"], { pool, act: { preserve: async () => {
      plan.push("error", "error");
      return { answer: "done" };
    } } });
    say("767 done", pages.slice(4).map(notice));
    expect(pages.slice(4).map((page) => count(page, "Done."))).toEqual([1, 1]);
  });

  it("767: the same on the bars page", async () => {
    const person = await t.account();
    expect((await decisionsOn(t.pool, "s2").ban(person.id, "rules")).answer).toBe("done");
    const { pool, plan } = tapped(t.pool);
    const pages = await play(t, ["2", "1", () => { plan.push("error"); return "no"; }, "", "q"], { pool });
    say("767 bars", pages.map(notice));
    expect(pages.slice(3).map((page) => [count(page, "Nothing was done."), count(page, UNREAD)])).toEqual([[1, 1], [1, 1]]);
  });

  it("767: declined with m, the note and the re-read fail, the list works", async () => {
    const [me, by, about] = [await t.account(), await t.account(), await t.account()];
    await t.friends(me, about);
    await t.report(by, about);
    await t.report(by, about);
    const { pool, plan } = tapped(t.pool);
    const pages = await play(t, ["1", "1", "yes", "m", () => { plan.push("error", "error"); return "no"; }, "b", "q"], { pool, account: me.id });
    say("767 declined, on the list", { first: pages[5]!.split("\n")[0], times: count(pages[5]!, UNREAD) });
    expect(count(pages[5]!, UNREAD)).toBe(1);
  });
});
