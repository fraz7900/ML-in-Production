// T-053 K3j (T-055 b2 repair): red reproductions for 181, 182, 172, 171, 550.
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

import { skipDbTests } from "../test-db.js";
import { decisionsOn } from "./decisions.js";
import { runMenu } from "./menu.js";
import { readReport } from "./report.js";
import { reportScreen } from "./screens.js";
import { readFixtures } from "./test-read-fixtures.js";

describe.skipIf(skipDbTests)("T-053 K3j (T-055 b2): red reproductions", { timeout: 60_000 }, () => {
  const t = readFixtures();
  const staff = { staff: "s1" };
  const write = (id: string, bio: string) => t.sql("UPDATE accounts SET bio = $2 WHERE id = $1", [id, bio]);
  const erase = async (id: string) => {
    await t.sql("UPDATE accounts SET status = 'suspended', status_reason = 'rules' WHERE id = $1", [id]);
    await t.sql("INSERT INTO account_erasures (account_id, asked_at, due_at) VALUES ($1, now(), now())", [id]);
  };

  async function play(
    keys: Array<string | ((p: string, setW: (v: number) => void) => string | Promise<string>)>,
    opts: { onDecision?: (s: string) => void } = {},
    initialWidth = 80,
  ) {
    let w = initialWidth;
    const out: string[] = [];
    await runMenu({
      pool: t.pool, reader: staff, act: decisionsOn(t.pool, "s1"), retentionDays: 30, adultsOnly: false,
      ...opts.onDecision && { onDecision: opts.onDecision },
      terminal: {
        width: () => w,
        print: (lines) => out.push(...lines),
        clear: () => out.push("---"),
        ask: async (p) => {
          out.push(p);
          const k = keys.shift();
          if (k === undefined) throw new Error(`unexpected prompt: ${p}`);
          return typeof k === "string" ? k : await k(p, (v) => { w = v; });
        },
      },
    });
    return out.join("\n");
  }

  async function reported(kept: string, present: string) {
    const [a, b] = [await t.account(), await t.account()];
    await write(b.id, kept);
    const id = await t.report(a, b, { context: "profile", bio: kept });
    await write(b.id, present);
    return { a, b, id };
  }

  it("181: deletion between standing and bio query must not print present bio", async () => {
    const { b, id } = await reported("CopyOnly", "PresentOnly");
    let hits = 0;
    const pool = {
      connect: async () => {
        const c = await t.pool.connect();
        return Object.create(c, {
          release: { value: (...args: unknown[]) => c.release(...(args as [])) },
          query: {
            value: async (q: string, ...args: unknown[]) => {
              if (typeof q === "string" && q.includes("SELECT bio FROM accounts WHERE id")) {
                hits++;
                await erase(b.id);
              }
              return c.query(q, ...(args as []));
            },
          },
        });
      },
    } as unknown as typeof t.pool;
    const res = await readReport(pool, staff, id);
    expect(hits).toBe(0);
    expect(res.answer).toBe("shown");
    // Now delete the account and confirm the single-statement standing() read shows only the kept copy.
    await erase(b.id);
    const after = await readReport(pool, staff, id);
    if (after.answer !== "shown") throw new Error("expected shown");
    const text = reportScreen(after.view, 80).join("\n");
    expect(text).toContain("CopyOnly");
    expect(text).not.toContain("PresentOnly");
  });

  it("181: deletion before pressing e does not reprint cached present bio", async () => {
    const { b } = await reported("CopyOnly", "PresentOnly");
    const out = await play(["1", "1", async () => { await erase(b.id); return "e"; }, "b", "b", "q"]);
    const afterE = out.slice(out.lastIndexOf("b back:"));
    expect(afterE).not.toContain("PresentOnly");
    expect((await t.lines()).filter((l) => l.action === "empty_bio")).toHaveLength(0);
  });

  it("182: replacement account with identical bio after confirmation is refused", async () => {
    const phone = randomUUID();
    const [a, b] = [await t.account(), await t.account(phone)];
    await write(b.id, "PresentOnly");
    await t.report(a, b, { context: "profile", bio: "CopyOnly" });
    let replacement = "";
    await play([
      "1", "1", "e",
      async () => {
        await t.sql("UPDATE accounts SET status = 'closed', closed_at = now() WHERE id = $1", [b.id]);
        const c = await t.account(phone);
        replacement = c.id;
        await write(c.id, "PresentOnly");
        return "empty";
      },
      "b", "b", "q",
    ]);
    const row = (await t.sql("SELECT bio FROM accounts WHERE id = $1", [replacement]))[0];
    expect(row.bio).toBe("PresentOnly");
    expect((await t.lines()).filter((l) => l.action === "empty_bio")).toHaveLength(0);
  });

  it("172: confirmation names the newer account when person registered anew before e", async () => {
    const phone = randomUUID();
    const [a, b] = [await t.account(), await t.account(phone)];
    await write(b.id, "PresentOnly");
    await t.report(a, b, { context: "profile", bio: "CopyOnly" });
    let newerHandle = "";
    const out = await play([
      "1", "1",
      async () => {
        await t.sql("UPDATE accounts SET status = 'closed', closed_at = now() WHERE id = $1", [b.id]);
        const c = await t.account(phone);
        newerHandle = c.handle;
        await write(c.id, "PresentOnly");
        return "e";
      },
      "no", "b", "b", "q",
    ]);
    const confirm = out.slice(out.lastIndexOf("Empty the bio"));
    expect(confirm).toContain("This is a newer account of the same phone.");
    expect(confirm).toContain(newerHandle);
    expect(confirm).not.toContain(b.handle);
  });

  it("171: suspended then deleted while confirmation is open says no account, not other text", async () => {
    const { b: b2 } = await reported("CopyOnly", "PresentOnly");
    const out = await play([
      "1", "1", "e",
      async () => { await erase(b2.id); return "empty"; },
      "b", "b", "q",
    ]);
    expect(out).not.toContain("Right after that, the bio had other text.");
    expect(out).toContain("That account was closed or deleted.");
  });

  it("550: empty bio after a done preserve resets onDecision to idle before asking", async () => {
    await reported("CopyOnly", "PresentOnly");
    const states: string[] = [];
    await play(["1", "1", "p", "preserve", "e", "no", "b", "b", "q"], {
      onDecision: (s) => states.push(s),
    });
    const lastDone = states.lastIndexOf("done");
    expect(lastDone).toBeGreaterThanOrEqual(0);
    expect(states.slice(lastDone + 1)).toContain("idle");
  });
});
