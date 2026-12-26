// T-053 K3c2: invitation codes and lost phone in the staff command.
import { describe, expect, it } from "vitest";

import { skipDbTests } from "../test-db.js";
import { decisionsOn, type Decisions } from "./decisions.js";
import { runMenu } from "./menu.js";
import { readFixtures } from "./test-read-fixtures.js";

describe.skipIf(skipDbTests)("T-053 K3c2: invitation codes and lost phone", { timeout: 60_000 }, () => {
  const t = readFixtures();

  async function play(inputs: Array<string | ((p: string) => string | Promise<string>)>, opts: {
    width?: number | (() => number); reader?: { staff: string; account?: string }; act?: Partial<Decisions>;
  } = {}) {
    const out: string[] = [];
    const wOpt = opts.width;
    const width: () => number = typeof wOpt === "function" ? wOpt : () => wOpt ?? 80;
    await runMenu({
      pool: t.pool, reader: opts.reader ?? { staff: "s1" }, retentionDays: 30, adultsOnly: false,
      act: { ...decisionsOn(t.pool, "s1"), ...opts.act },
      terminal: {
        width,
        clear: () => out.push("<clear>"),
        print: (lines) => out.push(...lines),
        ask: async (p) => {
          out.push(p);
          const next = inputs.shift();
          if (next === undefined) throw new Error(`unexpected prompt: ${p}`);
          return typeof next === "function" ? await next(p) : next;
        },
      },
    });
    expect(inputs).toEqual([]);
    return out.join("\n");
  }

  it("makes a plain invitation code (valid 14 days), groups of four, clears after Enter", async () => {
    const out = await play(["3", "no", "", "q"]);
    const lines = out.split("\n");
    const headerIdx = lines.findIndex((l) => l.startsWith("Invitation code (valid 14 days):"));
    expect(headerIdx).toBeGreaterThan(-1);
    expect(lines[headerIdx + 1]).toMatch(/^([A-Za-z0-9]{4} )+[A-Za-z0-9]{1,4}$/);
    expect(lines[headerIdx + 2]).toBe("Write it down or send it now. It is not shown again.");
    // showCodeOnce itself clears immediately after Enter (before the main menu's own clear).
    expect(lines[headerIdx + 4]).toBe("<clear>");
    expect(lines[headerIdx + 5]).toBe("<clear>");
    expect((await t.lines()).map((l) => l.action)).toEqual(["invite"]);
  });

  it("yes to 'account before?' routes directly to lost phone", async () => {
    const out = await play(["3", "yes", "no_such_handle", "q"]);
    expect(out).toContain("No account has that handle.");
  });

  it("distinguishes missing, own, suspended, banned and already closed accounts", async () => {
    const [me, susp, banned, closed] = [
      await t.account(), await t.account(), await t.account(),
      await t.account("12345678-1234-4234-8234-123456789012", "closed"),
    ];
    await t.sql("UPDATE accounts SET status = 'suspended', status_reason = 'rules' WHERE id = $1", [susp.id]);
    await t.sql("UPDATE accounts SET status = 'banned', status_reason = 'rules' WHERE id = $1", [banned.id]);
    expect(await play(["4", "nobody_here", "q"])).toContain("No account has that handle.");
    expect(await play(["4", me.handle, "q"], { reader: { staff: "s1", account: me.id } })).toContain("your own account");
    expect(await play(["4", susp.handle, "q"])).toContain("suspended");
    expect(await play(["4", banned.handle, "q"])).toContain("banned");
    const closedOut = await play(["4", closed.handle, "yes", "", "q"]);
    expect(closedOut).toContain("already closed");
    expect(closedOut).toContain("Write it down or send it now.");
  });

  it("lost phone: closes active account, prints linked code once, clears scrollback", async () => {
    const person = await t.account();
    const out = await play(["4", person.handle, "close", "", "q"]);
    expect(out).toContain("Only go on if you know this person and they asked you themselves.");
    expect(out).toContain("Write it down or send it now. It is not shown again.");
    expect(out.lastIndexOf("<clear>")).toBeGreaterThan(out.indexOf("Write it down"));
    expect((await t.sql("SELECT status FROM accounts WHERE id = $1", [person.id]))[0].status).toBe("closed");
    expect((await t.lines()).map((l) => l.action)).toEqual(["close_account", "invite"]);
  });

  it("lost phone: if makeInvitation fails after close, says so and retry makes the linked code", async () => {
    const person = await t.account();
    const real = decisionsOn(t.pool, "s1");
    let failInvite = true;
    const out = await play(["4", person.handle, "close", "q"], {
      act: {
        invite: async (after, days) => {
          if (failInvite) { failInvite = false; return { answer: "busy" }; }
          return real.invite(after, days);
        },
      },
    });
    expect(out).toContain("The old account is closed.");
    expect(out).toContain("Somebody lost their phone");
    expect((await t.sql("SELECT status FROM accounts WHERE id = $1", [person.id]))[0].status).toBe("closed");
    const retry = await play(["4", person.handle, "yes", "", "q"]);
    expect(retry).toContain("Write it down or send it now.");
  });

  it("refuses codes and lost phone in a window under 24 columns", async () => {
    const out = await play(["3", "4", "q"], { width: 18 });
    expect(out).toContain("under 24 columns");
    expect(out).not.toContain("account before");
    expect(out).not.toContain("exact handle");
  });
});
