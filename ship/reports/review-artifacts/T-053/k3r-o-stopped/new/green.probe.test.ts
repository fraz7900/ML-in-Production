// Does a fault that no test of the branch notices change what staff read? G1 to G4 are green on the head and red with the fault
// named: code-kept-in-sticky, unknown-closing-not-sticky, closed-by-any-line, newer-hint-always.
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { describe, expect, it } from "vitest";
import { decisionsOn, type Decisions } from "@src/staff/decisions.js";
import { runMenu } from "@src/staff/menu.js";
import { readFixtures } from "@src/staff/test-read-fixtures.js";

type Word = string | (() => Promise<string>);
describe("faults no test of the branch notices", { timeout: 60_000 }, () => {
  const t = readFixtures();
  async function play(words: Word[], act: Partial<Decisions> = {}, pool: Pool = t.pool) {
    const pages: string[] = [];
    let lines: string[] = [];
    await runMenu({
      pool, reader: { staff: "s1" }, retentionDays: 30, adultsOnly: false, invitationRequired: true,
      act: { ...decisionsOn(t.pool, "s1"), ...act }, terminal: {
        width: () => 90, print: (l) => { lines.push(...l); }, clear: () => { pages.push(lines.join("\n")); lines = []; },
        ask: async (prompt) => {
          const word = words.shift();
          if (word === undefined) throw new Error(`unexpected question ${prompt}`);
          return typeof word === "string" ? word : await word();
        },
      },
    });
    return [...pages, lines.join("\n")];
  }
  it("G1 the code is on one page only", async () => {
    let code = "";
    const pages = await play(["3", "no", "new", "", "q"], { invite: async (...args) => {
      const made = await decisionsOn(t.pool, "s1").invite(...args);
      if (made.answer === "done") code = made.code.replace(/[^A-Za-z0-9]/g, "");
      return made;
    } });
    expect(code).not.toBe("");
    expect(pages.filter((p) => p.replace(/[^A-Za-z0-9]/g, "").includes(code))).toHaveLength(1);
  });
  it("G2 an unknown closing stays through two failed readings", async () => {
    const person = await t.account();
    let offline = false;
    const pool = { connect: async () => { if (offline) throw new Error("offline"); return t.pool.connect(); } } as unknown as Pool;
    const pages = await play(["4", person.handle, "close", async () => "1", "2", "q"],
      { closeAccount: async () => { offline = true; return { answer: "unsure" }; } }, pool);
    const menus = pages.filter((p) => p.includes("q leave"));
    expect(menus).toHaveLength(4);
    for (const menu of menus.slice(1)) expect.soft(menu).toContain("not known whether it was closed");
  });
  it("G3 a person suspended once who deletes the account did it themselves", async () => {
    const person = await t.account();
    expect((await decisionsOn(t.pool, "s1").suspend(person.id, "rules")).answer).toBe("done");
    await t.sql("UPDATE accounts SET status = 'closed', suspended_until = NULL, closed_at = now() WHERE id = $1", [person.id]);
    await t.sql("INSERT INTO account_erasures (account_id, asked_at, due_at) VALUES ($1, now(), now() + interval '30 days')", [person.id]);
    const out = (await play(["4", person.handle, "x", "q"])).join("\n");
    expect(out).toContain("(by the person)");
    expect(out).not.toContain("(by us)");
  });
  it("G4 no way on is named when the person has a newer account already", async () => {
    const line = randomUUID();
    const person = await t.account(line);
    const pages = await play(["4", person.handle, async () => {
      expect((await decisionsOn(t.pool, "s2").closeAccount(person.id)).answer).toBe("done");
      await t.account(line);
      return "close";
    }, "q"]);
    const out = pages.join("\n");
    expect(out).toContain("A colleague has closed this account meanwhile.");
    expect(out).not.toContain("type code");
  });
});
