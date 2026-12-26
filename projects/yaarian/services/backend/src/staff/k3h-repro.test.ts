// T-053 K3h: red reproductions for 573, 556, 621/574, 571, 465, 623, 548.
import { describe, expect, it } from "vitest";

import { skipDbTests } from "../test-db.js";
import { decisionsOn } from "./decisions.js";
import { runMenu } from "./menu.js";
import { inForce } from "./read.js";
import { ago, readFixtures } from "./test-read-fixtures.js";

describe.skipIf(skipDbTests)("T-053 K3h: red reproductions", { timeout: 60_000 }, () => {
  const t = readFixtures();
  const staff = { staff: "s1" };
  const other = () => decisionsOn(t.pool, "s2");

  async function play(keys: Array<string | ((p: string, setW: (v: number) => void) => string | Promise<string>)>,
    opts: Record<string, unknown> = {}, initialWidth = 80) {
    let w = initialWidth;
    const out: string[] = [];
    await runMenu({
      pool: t.pool, reader: staff, act: decisionsOn(t.pool, "s1"), retentionDays: 30, adultsOnly: false,
      ...opts,
      terminal: {
        width: () => w,
        print: (lines: string[]) => out.push(...lines),
        clear: () => out.push("---"),
        ask: async (p: string) => {
          out.push(p);
          if (!keys.length) throw new Error(`unexpected prompt: ${p}`);
          const k = keys.shift()!;
          return typeof k === "string" ? k : k(p, (v) => { w = v; });
        },
      },
    });
    return out.join("\n");
  }

  async function setup(n = 1) {
    const [a, b] = [await t.account(), await t.account()];
    const ids: string[] = [];
    for (let i = 0; i < n; i++) ids.push(await t.report(a, b, { created_at: ago(n - i), text: `entry${i}` }));
    return { a, b, ids };
  }

  it.each(["done", "unsure"])("573: retry during continued outage keeps %s outcome", async (mode) => {
    await setup();
    let fail = false;
    let hits = 0;
    const pool = {
      connect: async () => {
        if (fail) { hits++; throw new Error("offline"); }
        const c = await t.pool.connect();
        let write = false;
        return Object.create(c, {
          release: { value: (...args: unknown[]) => c.release(...args as []) },
          query: {
            value: async (q: string, ...args: unknown[]) => {
              const v = await c.query(q, ...args as []);
              if (typeof q === "string" && q.includes("UPDATE accounts SET status")) write = true;
              if (write && q === "COMMIT") {
                fail = true;
                if (mode === "unsure") throw new Error("ack");
              }
              return v;
            },
          },
        });
      },
    } as unknown as typeof t.pool;
    const out = await play(["1", "1", "x", "1", "ban", "1", "q"], { pool, act: decisionsOn(pool, "s1") });
    const screens = out.split("---").slice(-2);
    expect(hits).toBeGreaterThanOrEqual(3);
    expect((await t.lines()).filter((l) => l.action === "ban")).toHaveLength(1);
    for (const s of screens) expect(s).toContain(mode === "done" ? "Done." : "Look again in a minute.");
  });

  it("556: arrival while on last report is shown before wrapping to first", async () => {
    const { a, b } = await setup(3);
    const out = await play([
      "1", "1", "m", "m",
      async () => { await t.report(a, b, { text: "entry3", created_at: new Date() }); return "m"; },
      "b", "b", "q",
    ]);
    expect(out.match(/entry\d/g)).toEqual(["entry0", "entry1", "entry2", "entry3"]);
  });

  it("621/574: empty first page of in force keeps total in one statement", async () => {
    const b = await t.account();
    let hits = 0;
    const pool = {
      connect: async () => {
        const c = await t.pool.connect();
        return Object.create(c, {
          release: { value: (...args: unknown[]) => c.release(...args as []) },
          query: {
            value: async (q: string, ...args: unknown[]) => {
              const v = await c.query(q, ...args as []);
              if (typeof q === "string" && q.includes("WITH barred AS")) {
                hits++;
                expect((await other().suspend(b.id, "rules")).answer).toBe("done");
              }
              return v;
            },
          },
        });
      },
    } as unknown as typeof t.pool;
    const page = await t.shown(inForce(pool, staff));
    expect(hits).toBe(1);
    expect(page.list.length).toBe(page.total);
  });

  it("571: close while report on screen before p does not preserve", async () => {
    const { ids } = await setup();
    await play([
      "1", "1",
      async () => { expect(await other().close(ids[0]!, "no_breach", "Checked.")).toEqual({ answer: "closed" }); return "p"; },
      "preserve", "b", "b", "q",
    ]);
    expect((await t.lines()).map((l) => l.action)).not.toContain("preserve");
  });

  it("571: preserve while sentence typed before confirmation does not close", async () => {
    const { ids } = await setup();
    await play([
      "1", "1", "c", "1",
      async () => { expect((await other().preserve(ids[0]!)).answer).toBe("done"); return "Checked."; },
      "close", "b", "b", "q",
    ]);
    expect((await t.lines()).map((l) => l.action)).not.toContain("close_report");
  });

  it("465: shrinking while confirmation word is asked refuses the decision", async () => {
    await setup();
    await play([
      "1", "1", "s", "1",
      (p, set) => { expect(p).toContain("Type suspend"); set(18); return "suspend"; },
      "b", "b", "q",
    ]);
    expect((await t.lines()).map((l) => l.action)).not.toContain("suspend");
  });

  it("465: narrow in force screen does not offer lift", async () => {
    const { b } = await setup();
    await other().ban(b.id, "rules");
    expect(await play(["2", "b", "q"], {}, 18)).not.toContain("to lift it");
  });

  it("623: declining one report with m does not block reaching the later one", async () => {
    const { a, b } = await setup(3);
    const me = await t.account();
    const ids = await t.sql("SELECT id FROM reports WHERE reporter = $1 ORDER BY created_at", [a.id]);
    await t.friends(me, a);
    const out = await play([
      "1", "1", "yes", "m", "no", "m", "yes", "b", "b", "q",
    ], { reader: { staff: "s1", account: me.id } });
    expect(ids.length).toBe(3);
    expect(b.id).toBeTruthy();
    expect(out).toContain("entry0");
    expect(out).not.toContain("entry1");
    expect(out).toContain("entry2");
  });

  it("548: changed notice names both preserved and closed", async () => {
    const { ids } = await setup();
    const out = await play([
      "1", "1", "c", "1", "Checked.",
      async () => { expect((await other().preserve(ids[0]!)).answer).toBe("done"); return "close"; },
      "b", "b", "q",
    ]);
    const tail = out.split("It changed meanwhile.").at(-1)!.split("---")[0]!;
    expect(tail).toContain("preserved");
    expect(tail).toContain("not closed");
  });
});
