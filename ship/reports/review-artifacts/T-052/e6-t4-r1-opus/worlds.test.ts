// Opus review of T-052 T4: random worlds (questions 1, 3, 4), races with a real second connection (6), menu paths (2, 5).
import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { describe, expect, it } from "vitest";

import { eraseProfileStep } from "../../projects/yaarian/services/backend/src/safety/erase/profile-step.js";
import { decisionsOn } from "../../projects/yaarian/services/backend/src/staff/decisions.js";
import { runMenu } from "../../projects/yaarian/services/backend/src/staff/menu.js";
import { declineReport, livePairOf, readReport } from "../../projects/yaarian/services/backend/src/staff/report.js";
import { reportScreen } from "../../projects/yaarian/services/backend/src/staff/screens.js";
import { readFixtures, type Account } from "../../projects/yaarian/services/backend/src/staff/test-read-fixtures.js";

const NEW = "What was between you and these people may be erased, so we can't tell whether you knew them. Do you want to open it? Type yes: ";
const OLD = "You know one of these two people. Read it anyway? Type yes: ";

describe("T4 worlds, races and menu", { timeout: 120_000 }, () => {
  const t = readFixtures();
  const overdue = async (id: string) => {
    await t.sql(`INSERT INTO erase_line (id, line) VALUES (1, now() - interval '48 hours')
      ON CONFLICT (id) DO UPDATE SET line = EXCLUDED.line`);
    await t.sql(`UPDATE accounts SET status = CASE WHEN status = 'active' THEN 'closed' ELSE status END,
      line_id = COALESCE(line_id, gen_random_uuid()),
      closed_at = CASE WHEN status IN ('active', 'closed') THEN now() - interval '673 hours' END WHERE id = $1`, [id]);
    await t.sql(`INSERT INTO account_erasures (account_id, asked_at, due_at)
      VALUES ($1, now() - interval '673 hours', now() + interval '47 hours') ON CONFLICT DO NOTHING`, [id]);
  };
  const erase = async (id: string) => { await overdue(id); expect(await eraseProfileStep(t.pool, id)).toBe(true); };
  const ROWS_OF = `DELETE FROM friendships f USING accounts a WHERE a.id IN (f.account_a, f.account_b)
    AND a.profile_erased_at IS NOT NULL`;
  const lastStep = () => t.sql(`DELETE FROM consent_owners; DELETE FROM pair_notice; ${ROWS_OF}`);

  it("in 200 random worlds nobody who was asked, and no friendship that was shown, is lost without a word", async () => {
    let seed = 20261228;
    const rnd = (max: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % max; };
    const seen: Record<string, number> = {};
    for (let world = 0; world < 200; world++) {
      // Not emptied in between (slow): each world has new people, and only their rows are read.
      // Three people with one to three accounts each, the last one living; some first accounts have no line.
      const persons: Account[][] = [];
      for (let p = 0; p < 3; p++) {
        const many = 1 + rnd(3);
        const own = many === 1 && rnd(2) === 0 ? null : randomUUID();
        const accounts: Account[] = [];
        for (let i = 0; i < many; i++) accounts.push(await t.account(own, i < many - 1 ? "closed" : "active"));
        persons.push(accounts);
      }
      const [me, by, about] = persons as [Account[], Account[], Account[]];
      const any = (of: Account[]) => of[rnd(of.length)]!;
      for (const [a, b] of [[me, by], [me, about], [by, about]] as const) {
        if (rnd(3) === 0) await t.friends(any(a), any(b), rnd(2) === 0);
      }
      const reader = { staff: "s1", account: me.at(-1)!.id };
      const id = await t.report(any(by), any(about));
      const ask = async () => (await readReport(t.pool, reader, id)).answer;
      const view = () => t.shown(readReport(t.pool, reader, id, { confirmed: true }));
      const [before, shownBefore] = [await ask(), (await view()).friendship];
      const everyone = persons.flat();
      const erased = everyone.filter((one) => !(one.id === me.at(-1)!.id) && rnd(4) === 0);
      for (const one of erased) {
        if (rnd(4) === 0) await t.sql("UPDATE accounts SET status = 'suspended', closed_at = NULL WHERE id = $1 AND status = 'active'", [one.id]);
        await erase(one.id);
      }
      expect(await ask()).toBe(before === "shown" && erased.length ? "cannot_tell" : before);
      await lastStep();
      const after = await ask();
      const shownAfter = (await view()).friendship;
      if (before === "you_know_them") expect(after).not.toBe("shown");
      expect(after === "shown").toBe(before === "shown" && erased.length === 0);
      if (shownBefore) expect(shownAfter).not.toBeNull();
      const pairErased = erased.some((one) => by.includes(one) || about.includes(one));
      if (shownAfter === null) expect(pairErased).toBe(false);
      if (shownAfter === "not_stored") expect(pairErased).toBe(true);
      // Decline and read decide the same.
      expect((await declineReport(t.pool, reader, id)).answer).toBe(after === "shown" ? "not_asked" : "noted");
      // Blocks against the reader from every account, new and old: nothing changes, neither the question nor the view.
      const plain = JSON.stringify(await view());
      for (const from of [...by, ...about]) for (const to of me) await t.block(from, to);
      expect(await ask()).toBe(after);
      expect(JSON.stringify(await view())).toBe(plain);
      const key = `${before} -> ${after}`;
      seen[key] = (seen[key] ?? 0) + 1;
    }
    console.log(JSON.stringify(seen));
    for (const key of ["you_know_them -> cannot_tell", "you_know_them -> you_know_them", "shown -> cannot_tell", "shown -> shown"]) {
      expect(seen[key] ?? 0).toBeGreaterThan(5);
    }
  });

  // A pool whose reads stop before the statement that `where` names (its nth time), until `act` has run on another connection.
  const paused = (where: string, act: () => Promise<unknown>, nth = 1) => {
    let met = 0;
    const pool = { connect: async () => {
      const client = await t.pool.connect();
      return new Proxy(client, { get: (target, key) => key === "query"
        ? async (text: string, ...args: unknown[]) => {
          if (typeof text === "string" && text.includes(where) && ++met === nth) await act();
          return (target.query as (...all: unknown[]) => Promise<unknown>)(text, ...args);
        }
        : typeof Reflect.get(target, key) === "function" ? (Reflect.get(target, key) as () => unknown).bind(target) : Reflect.get(target, key) });
    } } as unknown as typeof t.pool;
    return { pool, reached: () => met >= nth };
  };
  const onAnother = async (work: (db: PoolClient) => Promise<unknown>) => {
    const db = await t.pool.connect();
    try { await db.query("BEGIN"); await work(db); await db.query("COMMIT"); } finally { db.release(); }
  };
  const trio = async () => {
    const [me, by, about] = [await t.account(), await t.account(), await t.account()];
    await t.friends(me, about);
    await t.friends(by, about);
    return { me, by, about, reader: { staff: "s1", account: me.id }, id: await t.report(by, about) };
  };
  const ROWS_SQL = "SELECT 1 FROM friendships WHERE";
  const ERASED_SQL = "profile_erased_at IS NOT NULL LIMIT 1";
  const VIEW_SQL = "FROM friendships f";

  it.each([
    ["both steps before the rows are read", ROWS_SQL, "cannot_tell"],
    ["both steps between the two reads", ERASED_SQL, "you_know_them"],
  ])("order: %s", async (_name, where, answer) => {
    const p = await trio();
    await overdue(p.about.id);
    const stop = paused(where, async () => {
      expect(await eraseProfileStep(t.pool, p.about.id)).toBe(true);
      await onAnother(async (db) => { await db.query("DELETE FROM consent_owners"); await db.query("DELETE FROM pair_notice"); await db.query(ROWS_OF); });
    });
    // With the row there the second read is never reached: then the pause is not either, and the first question stands.
    expect((await readReport(stop.pool, p.reader, p.id)).answer).toBe(answer);
    expect(stop.reached()).toBe(where === ROWS_SQL);
  });

  it("order: the last step commits between the two reads while the profile was erased before", async () => {
    const p = await trio();
    await erase(p.about.id);
    // The last step has deleted, not committed: the row is still seen. Then it commits: the profile is seen.
    const other = await t.pool.connect();
    try {
      await other.query("BEGIN");
      await other.query("DELETE FROM consent_owners");
      await other.query("DELETE FROM pair_notice");
      await other.query(ROWS_OF);
      expect((await readReport(t.pool, p.reader, p.id)).answer).toBe("you_know_them");
      await other.query("COMMIT");
    } finally { other.release(); }
    expect((await readReport(t.pool, p.reader, p.id)).answer).toBe("cannot_tell");
  });

  it("the line about the two: both steps commit just before its row is read", async () => {
    const p = await trio();
    await overdue(p.about.id);
    const stop = paused(VIEW_SQL, async () => { expect(await eraseProfileStep(t.pool, p.about.id)).toBe(true); await lastStep(); });
    const view = await t.shown(readReport(stop.pool, p.reader, p.id, { confirmed: true }));
    expect(stop.reached()).toBe(true);
    expect(view).toMatchObject({ youKnowThem: true, friendship: "not_stored" });
  });

  it("the line about the two: both steps commit between its two reads, no row was ever there", async () => {
    const p = await trio();
    await t.sql("DELETE FROM consent_owners; DELETE FROM pair_notice; DELETE FROM friendships");
    await overdue(p.about.id);
    const stop = paused(ERASED_SQL, async () => { expect(await eraseProfileStep(t.pool, p.about.id)).toBe(true); }, 2);
    const view = await t.shown(readReport(stop.pool, p.reader, p.id, { confirmed: true }));
    expect(stop.reached()).toBe(true);
    expect(view.friendship).toBe("not_stored");
  });

  it("control: if the last step committed before the profile step, both reads would find nothing", async () => {
    const p = await trio();
    await overdue(p.about.id);
    await t.sql("DELETE FROM consent_owners; DELETE FROM pair_notice; DELETE FROM friendships");
    expect((await readReport(t.pool, p.reader, p.id)).answer).toBe("shown");
    expect(await eraseProfileStep(t.pool, p.about.id)).toBe(true);
    expect((await readReport(t.pool, p.reader, p.id)).answer).toBe("cannot_tell");
  });

  it("a rolled back profile step changes nothing", async () => {
    const p = await trio();
    await overdue(p.about.id);
    const failing = { connect: async () => {
      const client = await t.pool.connect();
      return new Proxy(client, { get: (target, key) => key === "query"
        ? async (text: unknown, ...args: unknown[]) => {
          const words = typeof text === "string" ? text : (text as { text: string }).text;
          if (words === "COMMIT") { await target.query("ROLLBACK"); throw new Error("lost"); }
          return (target.query as (...all: unknown[]) => Promise<unknown>)(text, ...args);
        }
        : typeof Reflect.get(target, key) === "function" ? (Reflect.get(target, key) as () => unknown).bind(target) : Reflect.get(target, key) });
    } } as unknown as typeof t.pool;
    await expect(eraseProfileStep(failing, p.about.id)).rejects.toThrow();
    await lastStep();
    expect((await readReport(t.pool, p.reader, p.id)).answer).toBe("you_know_them");
  });

  // The menu with typed answers. A step may be a function that changes the database while the question stands.
  const menu = async (reader: { staff: string; account?: string }, steps: (string | [string, () => Promise<unknown>])[]) => {
    const screen: string[] = [];
    await runMenu({
      pool: t.pool, reader, act: decisionsOn(t.pool, "s1"), adultsOnly: false, retentionDays: 30,
      terminal: { width: () => 80, clear: () => { screen.push("<clear>"); }, print: (lines: string[]) => screen.push(...lines),
        ask: async (prompt: string) => {
          screen.push(prompt);
          const step = steps.shift();
          if (step === undefined) throw new Error(`unexpected: ${prompt}`);
          if (typeof step === "string") return step;
          await step[1]();
          return step[0];
        } },
    } as unknown as Parameters<typeof runMenu>[0]);
    expect(steps).toEqual([]);
    return screen;
  };
  const log = async () => (await t.lines()).filter((line) => line.action !== "list");

  it("next of the pair: asked again, a no returns to the open one, Enter reads again without a question or a line", async () => {
    const p = await trio();
    const second = await t.report(p.by, p.about, { created_at: new Date() });
    await erase(p.about.id);
    await lastStep();
    const screen = await menu(p.reader, ["1", "1", "yes", "", "m", "no", "m", "yes", "b", "b", "q"]);
    expect(screen.filter((line) => line === NEW)).toHaveLength(3);
    expect(screen).not.toContain(OLD);
    expect(screen).toContain("Not read.");
    expect(await log()).toEqual([{ action: "open_report", report_id: p.id }, { action: "refused", report_id: second },
      { action: "open_report", report_id: second }]);
    expect((await livePairOf(t.pool, p.reader, p.id))).toEqual({ answer: "shown", view: [p.id, second] });
  });

  it("the profile goes, then the row, while the report is open: the line changes, no question, no second log line", async () => {
    const p = await trio();
    await overdue(p.about.id);
    const screen = await menu(p.reader, ["1", "1", "yes", ["", () => eraseProfileStep(t.pool, p.about.id)], ["", lastStep], "b", "b", "q"]);
    expect(screen.filter((line) => line === OLD)).toHaveLength(1);
    expect(screen).not.toContain(NEW);
    expect(screen.filter((line) => line.startsWith("The two were friends since"))).toHaveLength(2);
    expect(screen.filter((line) => line === "Whether the two were friends is not stored any more.")).toHaveLength(1);
    expect(await log()).toEqual([{ action: "open_report", report_id: p.id }]);
  });

  it("the question changes under the reader: the row goes while the first one stands (yes and no)", async () => {
    for (const word of ["yes", "no"]) {
      await t.sql(`ALTER TABLE staff_log DISABLE TRIGGER USER; TRUNCATE accounts, staff_log CASCADE;
        ALTER TABLE staff_log ENABLE ALWAYS TRIGGER staff_log_stamp; ALTER TABLE staff_log ENABLE ALWAYS TRIGGER staff_log_no_change`);
      const p = await trio();
      await erase(p.about.id);
      const screen = await menu(p.reader, ["1", "1", [word, lastStep], ...word === "yes" ? ["b"] : [], "b", "q"]);
      expect(screen).toContain(OLD);
      expect(screen).not.toContain(NEW);
      expect(await log()).toEqual([{ action: word === "yes" ? "open_report" : "refused", report_id: p.id }]);
    }
  });

  it("the report itself goes while the new question stands: said so, no line, and the menu goes on", async () => {
    for (const word of ["yes", "no"]) {
      const p = await trio();
      await erase(p.about.id);
      await lastStep();
      const lines = (await log()).length;
      const screen = await menu(p.reader, ["1", "1", [word, () => t.sql("DELETE FROM reports")], "b", "q"]);
      expect(screen.filter((line) => line === NEW)).toHaveLength(1);
      expect((await log()).length).toBe(lines);
      console.log(JSON.stringify(screen.slice(screen.indexOf(NEW) + 1, screen.indexOf(NEW) + 5)));
      await t.sql("TRUNCATE accounts CASCADE");
    }
  });

  it("no line, no text: a log line that cannot be stored shows nothing after a yes to the new question", async () => {
    const p = await trio();
    await erase(p.about.id);
    await lastStep();
    await t.withFailingCommit(async () => {
      expect(await readReport(t.pool, p.reader, p.id, { confirmed: true })).toEqual({ answer: "not_shown" });
      expect(await declineReport(t.pool, p.reader, p.id)).toEqual({ answer: "not_shown" });
    });
    expect(await log()).toEqual([]);
  });

  it("a person erased while suspended: asked, and what the screen then says", async () => {
    const p = await trio();
    await t.sql("UPDATE accounts SET status = 'suspended', status_reason = 'rules' WHERE id = $1", [p.about.id]);
    await erase(p.about.id);
    await lastStep();
    expect((await t.sql("SELECT status FROM accounts WHERE id = $1", [p.about.id]))[0].status).toBe("suspended");
    expect((await readReport(t.pool, p.reader, p.id)).answer).toBe("cannot_tell");
    const view = await t.shown(readReport(t.pool, p.reader, p.id, { confirmed: true }));
    expect(view.friendship).toBe("not_stored");
    console.log(reportScreen(view, 80).join("\n"));
  });

  it("prints the screen for each combination of row and erased profile", async () => {
    for (const row of ["none", "live", "removed"]) for (const gone of ["nobody", "by", "about", "old by", "old about"]) {
      await t.sql("TRUNCATE accounts CASCADE");
      const [lineBy, lineAbout] = [randomUUID(), randomUUID()];
      const [oldBy, by] = [await t.account(lineBy, "closed"), await t.account(lineBy)];
      const [oldAbout, about] = [await t.account(lineAbout, "closed"), await t.account(lineAbout)];
      if (row !== "none") await t.friends(by, about, row === "removed");
      const id = await t.report(by, about);
      const who = { nobody: null, by, about, "old by": oldBy, "old about": oldAbout }[gone]!;
      if (who) await erase(who.id);
      const read = async () => reportScreen(await t.shown(readReport(t.pool, { staff: "s1" }, id)), 80)
        .filter((line) => /friend|Interests|newer|deleted this/.test(line)).join(" | ");
      const first = await read();
      await lastStep();
      console.log(`${row} / ${gone}\n   rows there: ${first}\n   after S6:   ${await read()}`);
    }
  });
});
