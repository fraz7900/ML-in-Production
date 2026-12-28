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
    const out = await play(["3", "no", "new", "", "q"]);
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
    const closedOut = await play(["4", closed.handle, "code", "", "q"]);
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
    expect((await t.lines()).map((l) => l.action)).toEqual(["list", "close_account", "invite"]);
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
    const retry = await play(["4", person.handle, "code", "", "q"]);
    expect(retry).toContain("Write it down or send it now.");
  });

  it("refuses codes and lost phone in a window under 24 columns", async () => {
    const out = await play(["3", "4", "q"], { width: 18 });
    expect(out).toContain("under 24 columns");
    expect(out).not.toContain("account before");
    expect(out).not.toContain("exact handle");
  });

  it("closing 1: unsure after close says nobody can see it, and retry works even when an unseen linked code exists", async () => {
    const person = await t.account();
    const real = decisionsOn(t.pool, "s1");
    let first = true;
    const out = await play(["4", person.handle, "close", "q"], {
      act: {
        invite: async (after, days) => {
          if (first) {
            first = false;
            await real.invite(after, days);
            return { answer: "unsure" };
          }
          return real.invite(after, days);
        },
      },
    });
    expect(out).toContain("It is not known whether a code was made; nobody can see it.");
    expect(out).not.toContain("No code could be made now.");
    const retry = await play(["4", person.handle, "code", "", "q"]);
    expect(retry).toContain("Write it down or send it now.");
  });

  it("closing 2: shows 'Last used on this phone: about <day>' derived from SESSION_TTL_SECONDS and moves on renewal", async () => {
    const person = await t.account();
    await t.sql("INSERT INTO sessions (token_hash, account_id, expires_at) VALUES ('h1', $1, $2)",
      [person.id, new Date("2027-06-01T00:00:00Z")]);
    const before = await play(["4", person.handle, "no", "q"]);
    expect(before).toContain("Last used on this phone: about 2026-06-01 UTC");
    await t.sql("UPDATE sessions SET expires_at = $1 WHERE token_hash = 'h1'",
      [new Date("2027-12-01T00:00:00Z")]);
    const after = await play(["4", person.handle, "no", "q"]);
    expect(after).toContain("Last used on this phone: about 2026-12-01 UTC");
  });

  it("closing 3: shown code (groups of 4 with spaces) works via readInvitationCode for spaces, hyphens, plain, lowercase", async () => {
    const { readInvitationCode, InvitationCode } = await import("@yaarian/shared");
    const out = await play(["3", "no", "new", "", "q"]);
    const lines = out.split("\n");
    const idx = lines.findIndex((l) => l.startsWith("Invitation code (valid 14 days):"));
    const shown = lines[idx + 1]!;
    for (const variant of [shown, shown.replaceAll(" ", "-"), shown.replaceAll(" ", ""), shown.toLowerCase()]) {
      const parsed = readInvitationCode(variant);
      expect(InvitationCode.safeParse(parsed).success).toBe(true);
    }
  });

  it("closing 4: refuses close if account was deleted, suspended or replaced after screen was shown", async () => {
    const [del, susp, repl] = [await t.account(), await t.account(), await t.account()];
    const phone = "66666666-6666-4666-8666-666666666666";
    await t.sql("UPDATE accounts SET line_id = $2 WHERE id = $1", [repl.id, phone]);
    const outDel = await play(["4", del.handle, async () => {
      await t.sql("INSERT INTO account_erasures (account_id, asked_at, due_at) VALUES ($1, now(), now() + interval '30 days')",
        [del.id]);
      return "close";
    }, "q"]);
    expect(outDel).toContain("deleted");
    const outSusp = await play(["4", susp.handle, async () => {
      await t.sql("UPDATE accounts SET status = 'suspended', status_reason = 'rules' WHERE id = $1", [susp.id]);
      return "close";
    }, "q"]);
    expect(outSusp).toContain("suspended or banned");
    const outRepl = await play(["4", repl.handle, async () => {
      await t.sql("UPDATE accounts SET status = 'closed', closed_at = now(), install_hash = NULL WHERE id = $1", [repl.id]);
      await t.account(phone);
      return "close";
    }, "q"]);
    expect(outRepl).toContain("already closed");
    expect((await t.sql("SELECT status FROM accounts WHERE id = $1", [del.id]))[0].status).toBe("active");
    expect((await t.sql("SELECT status FROM accounts WHERE id = $1", [susp.id]))[0].status).toBe("suspended");
  });
});
