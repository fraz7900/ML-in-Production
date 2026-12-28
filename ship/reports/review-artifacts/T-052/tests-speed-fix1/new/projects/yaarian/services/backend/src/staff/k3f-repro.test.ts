// T-053 K3f: red reproductions for 571, 572, 574, 575, 576, 546, 547, 548.
import { describe, expect, it } from "vitest";

import { skipDbTests } from "../test-db.js";
import { decisionsOn } from "./decisions.js";
import { runMenu } from "./menu.js";
import { inForce, listReports, type Friendship } from "./read.js";
import { readReport } from "./report.js";
import { inForceScreen, listScreen } from "./screens.js";
import { ago, readFixtures } from "./test-read-fixtures.js";

describe.skipIf(skipDbTests)("T-053 K3f: red reproductions", { timeout: 60_000 }, () => {
  const t = readFixtures();
  const staff = { staff: "s1" };
  const other = () => decisionsOn(t.pool, "s2");
  const actions = async () => (await t.lines()).map((l) => l.action).filter((a) => !["list", "open_report"].includes(a));

  async function play(inputs: Array<string | ((prompt: string) => string | Promise<string>)>) {
    const screen: string[] = [];
    await runMenu({
      pool: t.pool, reader: staff, act: decisionsOn(t.pool, "s1"), adultsOnly: false, retentionDays: 30,
      terminal: {
        width: () => 80, clear: () => screen.push("<clear>"), print: (lines: string[]) => screen.push(...lines),
        ask: async (prompt: string) => {
          screen.push(prompt);
          if (!inputs.length) throw new Error(`unexpected prompt: ${prompt}`);
          const next = inputs.shift()!;
          return typeof next === "function" ? await next(prompt) : next;
        },
      },
    });
    expect(inputs).toHaveLength(0);
    return screen.join("\n");
  }

  function afterStatement(part: string, change: () => Promise<void>) {
    let hits = 0;
    return {
      hits: () => hits,
      pool: {
        connect: async () => {
          const c = await t.pool.connect();
          return Object.create(c, {
            release: { value: (...args: unknown[]) => c.release(...args as []) },
            query: {
              value: async (q: string, ...args: unknown[]) => {
                const v = await c.query(q, ...args as []);
                if (typeof q === "string" && q.includes(part) && hits++ === 0) await change();
                return v;
              },
            },
          });
        },
      } as unknown as typeof t.pool,
    };
  }

  it("571: preserve carries closed as well as preserved", async () => {
    const [a, b] = [await t.account(), await t.account()];
    const id = await t.report(a, b, { text: "first", created_at: ago(4) });
    const text = await play(["1", "1", "p", async (prompt) => {
      expect(prompt).toContain("Type preserve");
      expect(await other().close(id, "no_breach", "Checked.")).toEqual({ answer: "closed" });
      return "preserve";
    }, "b", "b", "q"]);
    const row = await t.sql("SELECT preserved, closed_by, outcome FROM reports WHERE id = $1", [id]);
    expect(row).toEqual([{ preserved: false, closed_by: "s2", outcome: "no_breach" }]);
    expect(await actions()).toEqual(["close_report"]);
    expect(text).toContain("changed meanwhile");
  });

  it("572: suspension after deletion during reason choice discloses the deletion", async () => {
    const [a, b] = [await t.account(), await t.account()];
    await t.report(a, b, { text: "first", created_at: ago(4) });
    const text = await play(["1", "1", "s", async (prompt) => {
      expect(prompt).toContain("Reason:");
      expect((await other().suspend(b.id, "review")).answer).toBe("done");
      await t.sql("INSERT INTO account_erasures (account_id, asked_at, due_at) VALUES ($1, now(), now() + interval '30 days')",
        [b.id]);
      return "3";
    }, "suspend", "b", "b", "q"]);
    const before = text.split("Type suspend")[0]!;
    expect(before).toContain("deleted this account");
  });

  it("574: in force snapshot does not display an active account as suspended", async () => {
    const [a, b] = [await t.account(), await t.account()];
    await t.report(a, b);
    expect((await other().suspend(b.id, "review")).answer).toBe("done");
    const hook = afterStatement("ORDER BY lower(handle), id", async () => {
      expect((await other().lift(b.id)).answer).toBe("done");
    });
    const view = await t.shown(inForce(hook.pool, staff));
    expect(hook.hits()).toBe(1);
    expect(view.list.every((l) => ["suspended", "banned"].includes(l.status))).toBe(true);
    expect(inForceScreen(view, 80).join("\n")).not.toContain("active");
  });

  it("574: open reports list and totals come from one snapshot", async () => {
    const [a, b] = [await t.account(), await t.account()];
    await t.report(a, b);
    const hook = afterStatement("FROM lines ORDER BY", async () => {
      await t.report(a, b);
    });
    const view = await t.shown(listReports(hook.pool, staff));
    expect(hook.hits()).toBe(1);
    expect(view.list[0]!.count).toBe(view.reports);
    expect(listScreen(view, 30).join("\n")).toContain("Open reports: 1");
  });

  it("575: close refuses a note with no visible text (zero-width joiner)", async () => {
    const [a, b] = [await t.account(), await t.account()];
    await t.report(a, b);
    await play(["1", "1", "c", "1", "\u200d", "close", "b", "b", "q"]);
    expect(await actions()).toEqual([]);
  });

  it("576: lift refuses a fresh ban with the same reason after a lift", async () => {
    const b = await t.account();
    expect((await other().ban(b.id, "rules")).answer).toBe("done");
    await play(["2", "1", async (prompt) => {
      expect(prompt).toContain("Type lift");
      expect((await other().lift(b.id)).answer).toBe("done");
      expect((await other().ban(b.id, "rules")).answer).toBe("done");
      return "lift";
    }, "b", "q"]);
    expect(await actions()).toEqual(["ban", "lift", "ban"]);
  });

  it("546: picks the friendship that ended last when one ended by closing", async () => {
    const [a, b, oldB] = [await t.account(), await t.account(), await t.account()];
    const phone = "88888888-8888-4888-8888-888888888888";
    await t.sql("UPDATE accounts SET line_id = $2 WHERE id = $1", [b.id, phone]);
    await t.sql("UPDATE accounts SET line_id = $2, status = 'closed', closed_at = $3, install_hash = NULL WHERE id = $1",
      [oldB.id, phone, ago(10)]);
    await t.friends(a, oldB, false);
    const recentEnd = ago(2);
    await t.friends(a, b, true);
    await t.sql("UPDATE friendships SET removed_at = $2 WHERE account_a = LEAST($1, $3) OR account_b = LEAST($1, $3)",
      [b.id, recentEnd, a.id]);
    const id = await t.report(a, b);
    const view = await t.shown(readReport(t.pool, staff, id));
    expect((view.friendship as Friendship | null)?.closed).toBe(false);
  });

  it("547: confirmation uses the handle from the pre-confirm re-read", async () => {
    const [a, b] = [await t.account(), await t.account()];
    await t.report(a, b);
    const text = await play(["1", "1", "s", async () => {
      await t.sql("UPDATE accounts SET handle = 'renamed_now' WHERE id = $1", [b.id]);
      return "1";
    }, "no", "b", "b", "q"]);
    const confirm = text.slice(text.indexOf("Suspend this"), text.indexOf("Type suspend"));
    expect(confirm).toContain("renamed_now");
  });
});
