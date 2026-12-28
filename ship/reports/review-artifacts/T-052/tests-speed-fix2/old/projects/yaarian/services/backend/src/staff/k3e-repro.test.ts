// T-053 K3e: red reproductions for 556, 557, 558, 559, 465, 573, 577.
import { describe, expect, it } from "vitest";

import { skipDbTests } from "../test-db.js";
import { decisionsOn } from "./decisions.js";
import { runMenu } from "./menu.js";
import { PAGE_SIZE } from "./read.js";
import { ago, readFixtures } from "./test-read-fixtures.js";

describe.skipIf(skipDbTests)("T-053 K3e: red reproductions", { timeout: 60_000 }, () => {
  const t = readFixtures();

  async function play(inputs: Array<string | ((prompt: string) => string | Promise<string>)>,
    options: Record<string, unknown> = {}) {
    const screen: string[] = [];
    const width = typeof options.width === "function" ? options.width as () => number : () => (options.width as number | undefined) ?? 80;
    await runMenu({
      pool: t.pool, reader: { staff: "s1" }, act: decisionsOn(t.pool, "s1"), adultsOnly: false, retentionDays: 30,
      ...options,
      terminal: {
        width,
        clear: () => screen.push("<clear>"),
        print: (lines: string[]) => screen.push(...lines),
        ask: async (prompt: string) => {
          screen.push(prompt);
          if (!inputs.length) throw new Error(`unexpected prompt: ${prompt}`);
          const next = inputs.shift()!;
          return typeof next === "function" ? await next(prompt) : next;
        },
      },
    });
    expect(inputs).toEqual([]);
    return screen.join("\n");
  }

  it.each([3, 5, 12])("556: flood line of %i reports: m visits all in time order with X of Y", async (n) => {
    const [a, b] = [await t.account(), await t.account()];
    for (let i = 1; i <= n; i++) {
      await t.report(a, b, { text: `flood word ${i} end`, created_at: ago(n + 1 - i) });
    }
    const out = await play(["1", "1", ...Array<string>(n).fill("m"), "b", "b", "q"]);
    for (let i = 1; i <= n; i++) {
      expect(out).toContain(`flood word ${i} end`);
    }
    expect(out).toContain(`1 of ${n}`);
    expect(out).toContain(`${n} of ${n}`);
  });

  it("556: flood line still visits all remaining when one is closed and a new one arrives", async () => {
    const [a, b] = [await t.account(), await t.account()];
    const ids = [
      await t.report(a, b, { text: "alpha", created_at: ago(5) }),
      await t.report(a, b, { text: "beta", created_at: ago(4) }),
      await t.report(a, b, { text: "gamma", created_at: ago(3) }),
    ];
    const out = await play([
      "1", "1",
      async () => {
        await t.sql("UPDATE reports SET opened_at = now() WHERE id = $1", [ids[1]!]);
        expect(await decisionsOn(t.pool, "s2").close(ids[1]!, "no_breach", "Done.")).toEqual({ answer: "closed" });
        await t.report(a, b, { text: "delta", created_at: ago(1) });
        return "m";
      },
      "m", "m", "b", "b", "q",
    ]);
    expect(out).toContain("alpha");
    expect(out).toContain("gamma");
    expect(out).toContain("delta");
  });

  it("557: notice from one report does not stand under the next report opened with m", async () => {
    const [a, b] = [await t.account(), await t.account()];
    await t.report(a, b, { text: "first report", created_at: ago(3) });
    await t.report(a, b, { text: "second report", created_at: ago(2) });
    const out = await play(["1", "1", "p", "preserve", "m", "b", "b", "q"]);
    const second = out.slice(out.lastIndexOf("Words of the reporter:"));
    expect(second).toContain("second report");
    expect(second).not.toContain("Done.");
  });

  it("558: m with no other report asks again instead of leaving", async () => {
    const [a, b] = [await t.account(), await t.account()];
    await t.report(a, b, { text: "only one" });
    const out = await play(["1", "1", "m", "b", "b", "q"]);
    const prompt = "p preserve, s suspend, x ban, c close, b back: ";
    expect(out).toContain(`${prompt}\n${prompt}`);
  });

  it("559: closing the only line on the last page moves back to the last page that exists", async () => {
    const b = await t.account();
    for (let i = 0; i < PAGE_SIZE + 1; i++) await t.report(await t.account(), b, { created_at: ago(20 - i) });
    const out = await play(["1", "n", "1", "c", "1", "Checked.", "close", "b", "b", "q"]);
    const heads = out.split("\n").filter((line) => line.startsWith("Open reports:"));
    expect(heads.at(-1)).toContain("Open reports: 10 in 10 lines. Page 1.");
  });

  it("465: under 24 columns offers no decisions and prints no names on confirmation", async () => {
    const [a, b] = [await t.account(), await t.account()];
    await t.report(a, b, { text: "secret text" });
    const out = await play(["1", "1", "b", "b", "q"], { width: 18 });
    expect(out).toContain("under 24 columns");
    expect(out).not.toMatch(/p preserve|s suspend|x ban|c close|secret text/);
    expect(out).not.toContain(b.handle);
  });

  it("465: if window narrows before confirmation, confirmation shows no handle", async () => {
    const [a, b] = [await t.account(), await t.account()];
    await t.report(a, b, { text: "report text" });
    let w = 80;
    const out = await play(["1", "1", () => { w = 18; return "s"; }, "1", "no", "b", "b", "q"], { width: () => w });
    const afterPrompt = out.slice(out.indexOf("Reason:"));
    expect(afterPrompt).toContain("under 24 columns");
    expect(afterPrompt).not.toContain(b.handle);
  });

  it.each(["done", "unsure"])("573: sustained outage keeps %s notice across failed report and list reads", async (mode) => {
    const [a, b] = [await t.account(), await t.account()];
    await t.report(a, b, { text: "first", created_at: ago(4) });
    let down = false;
    const pool = {
      connect: async () => {
        if (down) throw new Error("offline");
        const c = await t.pool.connect();
        let wrote = false;
        return Object.create(c, {
          release: { value: (...args: unknown[]) => c.release(...args as []) },
          query: {
            value: async (q: string, ...args: unknown[]) => {
              const v = await c.query(q, ...args as []);
              if (typeof q === "string" && q.includes("UPDATE accounts SET status")) wrote = true;
              if (wrote && q === "COMMIT") {
                down = true;
                if (mode === "unsure") throw new Error("lost ack");
              }
              return v;
            },
          },
        });
      },
    } as unknown as typeof t.pool;
    const out = await play(["1", "1", "x", "1", "ban", "q"], { pool, act: decisionsOn(pool, "s1") });
    const after = out.slice(out.lastIndexOf("Type ban"));
    expect(after).toContain(mode === "done" ? "Done." : "Look again in a minute.");
  });

  it("577: m asks you_know_them when a new friendship appears after the first report opened", async () => {
    const [a, b, me] = [await t.account(), await t.account(), await t.account()];
    await t.report(a, b, { text: "first", created_at: ago(4) });
    await t.report(a, b, { text: "second", created_at: ago(2) });
    const out = await play([
      "1", "1",
      async () => {
        await t.friends(me, a);
        return "m";
      },
      // F-T-053-623 keeps the reader on the current report after declining m, so leave twice.
      "no", "b", "b", "q",
    ], { reader: { staff: "s1", account: me.id } });
    expect(out).toContain("Read it anyway?");
    expect(out).not.toContain("second");
  });
});
