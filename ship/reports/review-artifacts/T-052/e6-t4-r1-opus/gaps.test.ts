// Opus review of T-052 T4: four true properties of the slice that its own tests do not hold. Green at 9378616e; each turns red
// with its fault (faults.mjs: q_order, view_order, only_closed, interests_of_living), under which asked-erased.test.ts stays green.
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

import { eraseProfileStep } from "../../projects/yaarian/services/backend/src/safety/erase/profile-step.js";
import { declineReport, readReport } from "../../projects/yaarian/services/backend/src/staff/report.js";
import { reportScreen } from "../../projects/yaarian/services/backend/src/staff/screens.js";
import { readFixtures } from "../../projects/yaarian/services/backend/src/staff/test-read-fixtures.js";

describe("T4: properties without a test", { timeout: 30_000 }, () => {
  const t = readFixtures();
  const overdue = async (id: string) => {
    await t.sql(`INSERT INTO erase_line (id, line) VALUES (1, now() - interval '48 hours')
      ON CONFLICT (id) DO UPDATE SET line = EXCLUDED.line`);
    await t.sql(`UPDATE accounts SET closed_at = CASE WHEN status = 'closed' THEN now() - interval '673 hours' END WHERE id = $1`, [id]);
    await t.sql(`INSERT INTO account_erasures (account_id, asked_at, due_at)
      VALUES ($1, now() - interval '673 hours', now() + interval '47 hours')`, [id]);
  };
  const both = async (id: string) => {
    expect(await eraseProfileStep(t.pool, id)).toBe(true);
    await t.sql("DELETE FROM consent_owners; DELETE FROM pair_notice; DELETE FROM friendships");
  };
  // Runs `act` on other connections just before the one statement that contains `where`.
  const before = (where: string, act: () => Promise<unknown>) => {
    let met = 0;
    const pool = { connect: async () => {
      const client = await t.pool.connect();
      return Object.create(client, {
        release: { value: (...args: []) => client.release(...args) },
        query: { value: async (sql: string, ...args: []) => {
          if (sql.includes(where) && ++met === 1) await act();
          return client.query(sql, ...args);
        } },
      });
    } } as unknown as typeof t.pool;
    return { pool, met: () => met };
  };
  const trio = async () => {
    const line = randomUUID();
    const [me, by, about] = [await t.account(), await t.account(), await t.account(line, "closed")];
    await t.friends(me, about);
    await t.friends(by, about);
    await overdue(about.id);
    return { about, reader: { staff: "s1", account: me.id }, id: await t.report(by, about) };
  };

  it("q_order: asks when both steps commit just before the rows are read", async () => {
    const p = await trio();
    const stop = before("SELECT 1 FROM friendships WHERE", () => both(p.about.id));
    expect(await readReport(stop.pool, p.reader, p.id)).toEqual({ answer: "cannot_tell" });
    expect(stop.met()).toBe(1);
  });

  it("view_order: says not stored when both steps commit just before the row of the two is read", async () => {
    const p = await trio();
    const stop = before("FROM friendships f", () => both(p.about.id));
    expect(await t.shown(readReport(stop.pool, p.reader, p.id, { confirmed: true }))).toMatchObject({ friendship: "not_stored" });
    expect(stop.met()).toBe(1);
  });

  it("only_closed: asks about an account that was deleted while suspended, which is erased and never closed", async () => {
    const [me, by, about] = [await t.account(), await t.account(), await t.account(null, "suspended")];
    await overdue(about.id);
    await both(about.id);
    const [reader, id] = [{ staff: "s1", account: me.id }, await t.report(by, about)];
    expect(await readReport(t.pool, reader, id)).toEqual({ answer: "cannot_tell" });
    expect(await declineReport(t.pool, reader, id)).toEqual({ answer: "noted" });
    expect(await t.shown(readReport(t.pool, reader, id, { confirmed: true }))).toMatchObject({ friendship: "not_stored" });
  });

  it("interests_of_living: the interests line is that of the reported account, not of its successor", async () => {
    const line = randomUUID();
    const [by, old, next] = [await t.account(), await t.account(line, "closed"), await t.account(line)];
    const [aboutOld, aboutNext] = [await t.report(by, old), await t.report(by, next)];
    await overdue(old.id);
    expect(await eraseProfileStep(t.pool, old.id)).toBe(true);
    const says = async (id: string) => reportScreen(await t.shown(readReport(t.pool, { staff: "s1" }, id)), 80)
      .includes("Interests and languages of the reported account: not stored any more.");
    expect([await says(aboutOld), await says(aboutNext)]).toEqual([true, false]);
  });
});
