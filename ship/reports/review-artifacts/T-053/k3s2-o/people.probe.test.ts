// 763 (the look-up against codes.ts) and 762 (m).
import { randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";

import { makeInvitation } from "@src/staff/codes.js";
import { decisionsOn } from "@src/staff/decisions.js";
import { readFixtures } from "@src/staff/test-read-fixtures.js";

import { count, notice, play, say, tapped, type Input } from "./kit.js";

const NEWEST = "Look up this person's newest handle instead.";

describe("K3s look-up and pair", () => {
  const t = readFixtures();
  const colleague = () => decisionsOn(t.pool, "s2");
  // Looks a handle up; says whether the question "Type code" came, and what the menu says otherwise.
  async function lookUp(handle: string, word = "cancel") {
    const inputs: Input[] = ["4", handle, (prompt) => {
      if (!prompt.startsWith("Type code")) return "q";
      inputs.push(...word === "code" ? [(p: string) => { if (p.startsWith("Press Enter")) inputs.push("q"); return p.startsWith("Press Enter") ? "" : "q"; }] : ["q"]);
      return word;
    }];
    const pages = await play(t, inputs);
    return { asked: pages[2]!.includes("Type code"), menu: notice(pages[2]!), pages };
  }

  it("763: the look-up asks for the word exactly where codes.ts makes a code", async () => {
    let asked = 0;
    let refused = 0;
    const statuses = ["closed", "closed", "closed", "active", "suspended", "banned"];
    // All lines of one to three accounts; the last may live. closed_at runs against lock_seq in half of them.
    for (const last of statuses.slice(2)) for (const size of [1, 2, 3]) for (const backwards of [false, true]) for (const erase of [false, true]) {
      // A closed account always has a line (accounts_closed_check of migration 029).
      const line = randomUUID();
      const people = [];
      for (let i = 0; i < size; i++) people.push(await t.account(line, i === size - 1 ? last : "closed"));
      for (const [i, person] of people.entries()) {
        if (backwards) await t.sql("UPDATE accounts SET closed_at = now() - make_interval(hours => $2) WHERE id = $1 AND status = 'closed'", [person.id, i]);
        if (erase && i === size - 1) await t.sql(`INSERT INTO account_erasures (account_id, asked_at, due_at) VALUES ($1, now(), now() + interval '30 days')`, [person.id]);
      }
      for (const [i, person] of people.entries()) {
        if (i === size - 1 && last !== "closed") continue;
        const found = await lookUp(person.handle);
        const made = await makeInvitation({ pool: t.pool } as never, "s9", { days: 14, after: person.id, shownAccountId: person.id });
        expect.soft(found.asked, `${size} ${last} ${i} ${made.answer} ${found.menu}`).toBe(made.answer === "done");
        expect.soft(found.menu.includes(NEWEST), `${size} ${last} ${i} ${made.answer}`).toBe(made.answer === "changed");
        if (found.asked) asked++; else refused++;
        for (const other of people) if (other !== person) expect(found.pages.join("\n")).not.toContain(other.handle);
      }
    }
    say("763 rule", { asked, refused });
    expect(asked).toBeGreaterThan(10);
    expect(refused).toBeGreaterThan(10);
  });

  it("763: closed by staff, then closed again: the newest handle leads to a code", async () => {
    const line = randomUUID();
    const first = await t.account(line);
    expect((await colleague().closeAccount(first.id)).answer).toBe("done");
    const second = await t.account(line);
    expect((await colleague().closeAccount(second.id)).answer).toBe("done");
    const old = await lookUp(first.handle);
    const newest = await lookUp(second.handle, "code");
    say("763 staff", { old: old.menu, newest: newest.pages.map(notice) });
    expect(old.menu).toContain(NEWEST);
    expect(newest.pages.join("\n")).toContain("Invitation code (valid 14 days):");
  });

  it("763: a newer account that comes and goes between the look-up and the word", async () => {
    const line = randomUUID();
    const old = await t.account(line, "closed");
    const pages = await play(t, ["4", old.handle, async () => { await t.account(line, "closed"); return "code"; }, "4", old.handle, "q"]);
    say("763 between", pages.map(notice));
    expect(pages[3]).toContain("This person has had another account since. No code was made. Look the handle up again.");
    expect(pages[5]).toContain(NEWEST);
    expect(await t.sql("SELECT 1 FROM invitations")).toEqual([]);
  });

  it("763: what becomes of a decision made just before", async () => {
    const line = randomUUID();
    const old = await t.account(line, "closed");
    await t.account(line, "closed");
    const barred = await t.account(null, "suspended");
    for (const handle of [old.handle, barred.handle]) {
      const pages = await play(t, ["3", "no", "new", "", "4", handle, "", "q"]);
      say("763 decision before", pages.slice(4).map(notice));
    }
  });

  // 762
  const opens = async () => (await t.lines()).filter((row) => row.action === "open_report").map((row) => row.report_id as string);
  async function pair(n: number) {
    const [by, about] = [await t.account(), await t.account()];
    const ids: string[] = [];
    for (let i = 0; i < n; i++) ids.push(await t.report(by, about, { created_at: new Date(Date.now() - 60_000 * (n - i)), text: `Text ${i}` }));
    return { by, about, ids };
  }
  // A report closed by a colleague without an open_report line of its own in what is counted.
  const shut = (id: string) => t.sql("UPDATE reports SET opened_at = now(), closed_at = now(), closed_by = 's2', outcome = 'no_breach', note = 'x' WHERE id = $1", [id]);
  const textOf = (page: string) => /Text \d/.exec(page)?.[0] ?? "-";

  it.each([["sibling", [1]], ["both", [0, 1]], ["the one on the screen", [0]]] as [string, number[]][])("762: closed meanwhile: %s", async (name, closed) => {
    const { ids } = await pair(2);
    const pages = await play(t, ["1", "1", async () => { for (const i of closed) await shut(ids[i]!); return "m"; }, "", "b", "b", "q"]);
    const opened = (await opens()).map((id) => ids.indexOf(id));
    say(`762 ${name}`, { opened, m: textOf(pages[3]!), sentence: count(pages[3]!, "No other open report."), afterEnter: count(pages[4]!, "No other open report.") });
    if (closed.includes(1)) {
      expect(opened).toEqual([0]);
      expect([textOf(pages[3]!), count(pages[3]!, "No other open report."), count(pages[4]!, "No other open report.")]).toEqual(["Text 0", 1, 0]);
    } else expect([opened, textOf(pages[3]!)]).toEqual([[0, 1], "Text 1"]);
  });

  it("762: the sibling closes and a new one arrives", async () => {
    const { by, about, ids } = await pair(2);
    const pages = await play(t, ["1", "1", async () => { await shut(ids[1]!); ids.push(await t.report(by, about, { created_at: new Date(), text: "Text 2" })); return "m"; }, "b", "b", "q"]);
    expect([(await opens()).map((id) => ids.indexOf(id)), textOf(pages[3]!)]).toEqual([[0, 2], "Text 2"]);
  });

  it("762: the read of the pair fails", async () => {
    const { ids } = await pair(2);
    const { pool, plan } = tapped(t.pool);
    const pages = await play(t, ["1", "1", async () => { plan.push("error"); return "m"; }, "b", "b", "q"], { pool });
    say("762 pair read fails", { opened: (await opens()).map((id) => ids.indexOf(id)), page: textOf(pages[3]!) });
    expect((await opens()).map((id) => ids.indexOf(id))).toEqual([0, 1]);
  });

  it("762: the pair is read, the report on the screen cannot be read again", async () => {
    const { ids } = await pair(2);
    const { pool, plan } = tapped(t.pool);
    const pages = await play(t, ["1", "1", async () => { await shut(ids[1]!); plan.push("ok", "error"); return "m"; }, "b", "q"], { pool });
    say("762 second read fails", pages[3]!.split("\n")[0]);
    expect((await opens()).map((id) => ids.indexOf(id))).toEqual([0]);
  });

  it("762: m through three reports, round and round", async () => {
    const { ids } = await pair(3);
    const pages = await play(t, ["1", "1", "m", "m", "m", "m", "b", "b", "q"]);
    say("762 round", { opened: (await opens()).map((id) => ids.indexOf(id)), pages: pages.slice(2, 7).map(textOf) });
    expect((await opens()).map((id) => ids.indexOf(id))).toEqual([0, 1, 2, 0, 1]);
  });

  it("762: a sibling that is declined again and again: m never opens the report on the screen", async () => {
    const { about, ids } = await pair(2);
    const me = await t.account();
    await t.friends(me, about);
    const inputs: Input[] = ["1", "1", "yes", "m", "no", "m", "no", "m", "yes", "b", "b", "q"];
    const pages = await play(t, inputs, { account: me.id });
    say("762 declined", { opened: (await opens()).map((id) => ids.indexOf(id)), pages: pages.map((p) => `${textOf(p)} ${p.split("\n").at(-1)!.slice(0, 40)}`),
      log: (await t.lines()).map((row) => `${row.action} ${ids.indexOf(row.report_id)}`) });
    expect((await opens()).map((id) => ids.indexOf(id))).toEqual([0, 1]);
  });

  it("762: a decision on the report, then m with no other left", async () => {
    const { ids } = await pair(2);
    const pages = await play(t, ["1", "1", "p", "preserve", async () => { await shut(ids[1]!); return "m"; }, "b", "b", "q"], { act: { preserve: async () => ({ answer: "unsure" }) } });
    say("762 decision then m", { before: count(pages[4]!, "It is not known whether it was done."), after: count(pages[5]!, "It is not known whether it was done."),
      list: count(pages[6]!, "It is not known whether it was done."), menu: count(pages[7]!, "It is not known whether it was done.") });
  });
});
