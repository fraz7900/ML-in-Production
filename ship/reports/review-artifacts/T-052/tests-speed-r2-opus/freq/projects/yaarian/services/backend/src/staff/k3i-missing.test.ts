// T-053 K3i: missing fault tests for 682 (all faults of k3c2-opus/faults.mjs), 603 (lock_seq), and 676 (interrupted).
import { describe, expect, it } from "vitest";

import { Delivery } from "../delivery.js";
import { skipDbTests } from "../test-db.js";
import { makeInvitation } from "./codes.js";
import { decisionsOn, type Decisions } from "./decisions.js";
import { runMenu } from "./menu.js";
import { findByHandle } from "./read.js";
import { readFixtures } from "./test-read-fixtures.js";

describe.skipIf(skipDbTests)("T-053 K3i: 682, 603, and 676 missing coverage", { timeout: 60_000 }, () => {
  const t = readFixtures();
  const staff = { staff: "s1" };

  async function play(
    keys: Array<string | (() => string | Promise<string>)>,
    opts: {
      reader?: { staff: string; account?: string };
      act?: Partial<Decisions>;
      isInterrupted?: () => boolean;
      onDecision?: (s: string) => void;
    } = {},
  ) {
    const out: string[] = [];
    await runMenu({
      pool: t.pool, reader: opts.reader ?? staff, retentionDays: 30, adultsOnly: false,
      act: { ...decisionsOn(t.pool, "s1"), ...opts.act },
      ...opts.isInterrupted && { isInterrupted: opts.isInterrupted },
      ...opts.onDecision && { onDecision: opts.onDecision },
      terminal: {
        width: () => 80,
        clear: () => out.push("<clear>"),
        print: (lines) => out.push(...lines),
        ask: async (p) => {
          out.push(p);
          const k = keys.shift();
          if (k === undefined) throw new Error(`unexpected prompt: ${p}`);
          return typeof k === "string" ? k : await k();
        },
      },
    });
    return out.join("\n");
  }

  it("682: exact handle, case-insensitive, framed, warnings, age, 14-day linked code, clear before code", async () => {
    const a = await t.account();
    // close-by-prefix: prefix does not match.
    expect(await findByHandle(t.pool, staff, a.handle.slice(0, 4))).toEqual({ answer: "not_found" });
    // case-matters: uppercase matches.
    const found = await findByHandle(t.pool, staff, a.handle.toUpperCase());
    expect(found.answer).toBe("shown");
    // own-not-asked.
    const ownOut = await play(["4", a.handle, "q"], { reader: { staff: "s1", account: a.id } });
    expect(ownOut).toContain("your own account");
    // any-word-closes.
    const noClose = await play(["4", a.handle, "maybe", "q"]);
    expect(noClose).toContain("Nothing was done.");
    expect((await t.sql("SELECT status FROM accounts WHERE id = $1", [a.id]))[0].status).toBe("active");
    // Full close -> linked 14-day code -> cleared before showing.
    const out = await play(["4", a.handle, "close", "", "q"]);
    expect(out).toContain(`│ ${a.handle}`);
    expect(out).toContain("Account since:");
    expect(out).toContain("Only go on if you know this person and they asked you themselves.");
    expect(out).toContain("Friends and chats do not come back. Blocks and call restrictions carry over with the linked code.");
    const invIdx = out.indexOf("Invitation code (valid 14 days):");
    expect(invIdx).toBeGreaterThan(-1);
    expect(out.lastIndexOf("<clear>", invIdx)).toBeGreaterThan(out.indexOf("Type close"));
    const inv = await t.sql("SELECT after_account_id, expires_at FROM invitations");
    expect(inv).toHaveLength(1);
    expect(inv[0].after_account_id).toBe(a.id);
    const days = (new Date(inv[0].expires_at).getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(13);
  });

  it("682: no-recheck, recheck-without-id, close-unsure, plain-unsure, barred-newer-ignored", async () => {
    // no-recheck (deleted meanwhile).
    const del = await t.account();
    const outDel = await play(["4", del.handle, async () => {
      await t.sql("INSERT INTO account_erasures (account_id, asked_at, due_at) VALUES ($1, now(), now() + interval '30 days')",
        [del.id]);
      return "close";
    }, "q"]);
    expect(outDel).toContain("deleted");
    expect((await t.sql("SELECT status FROM accounts WHERE id = $1", [del.id]))[0].status).toBe("active");

    // recheck-without-id (replaced with same handle).
    const line = "88888888-8888-4888-8888-888888888888";
    const old = await t.account(line);
    const outRepl = await play(["4", old.handle, async () => {
      await t.sql("UPDATE accounts SET handle = 'old_moved', status = 'closed', closed_at = now() WHERE id = $1", [old.id]);
      const repl = await t.account(line);
      await t.sql("UPDATE accounts SET handle = $2 WHERE id = $1", [repl.id, old.handle]);
      return "close";
    }, "q"]);
    expect(outRepl).toContain("changed meanwhile");

    // close-unsure-says-nothing-done.
    const u = await t.account();
    const outCloseUnsure = await play(["4", u.handle, "close", "q"], {
      act: { closeAccount: async () => ({ answer: "unsure" }) },
    });
    expect(outCloseUnsure).toContain("It is not known whether it was closed.");

    // plain-unsure-says-none-made.
    const outPlainUnsure = await play(["3", "no", "new", "q"], {
      act: { invite: async () => ({ answer: "unsure" }) },
    });
    expect(outPlainUnsure).toContain("It is not known whether a code was made");

    // barred-newer-ignored.
    const bLine = "99999999-9999-4999-8999-999999999999";
    const bOld = await t.account(bLine, "closed");
    await t.account(bLine, "banned");
    const outBarred = await play(["4", bOld.handle, "q"]);
    expect(outBarred).toContain("banned");
  });

  it("603: makeInvitation orders accounts of a line by lock_seq, not closed_at", async () => {
    const line = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const earlierSeq = await t.account(line, "closed");
    const laterSeq = await t.account(line, "closed");
    // Give earlierSeq a NEWER closed_at so ORDER BY closed_at disagrees with ORDER BY lock_seq.
    await t.sql("UPDATE accounts SET closed_at = now() WHERE id = $1", [earlierSeq.id]);
    await t.sql("UPDATE accounts SET closed_at = now() - interval '2 days' WHERE id = $1", [laterSeq.id]);
    const res = await makeInvitation({ pool: t.pool, delivery: new Delivery(undefined) } as never, "s1", {
      days: 14, after: earlierSeq.id,
    });
    expect(res.answer).toBe("done");
    const inv = await t.sql("SELECT after_account_id FROM invitations");
    expect(inv).toEqual([{ after_account_id: laterSeq.id }]);
  });

  it("676: if interrupted during closeAccount, does not issue a code and tells the reader", async () => {
    const a = await t.account();
    let stopped = false;
    let invited = false;
    const real = decisionsOn(t.pool, "s1");
    const out = await play(["4", a.handle, "close", "q"], {
      isInterrupted: () => stopped,
      act: {
        closeAccount: async (id) => {
          const r = await real.closeAccount(id);
          stopped = true;
          return r;
        },
        invite: async (after, days) => {
          invited = true;
          return real.invite(after, days);
        },
      },
    });
    expect(invited).toBe(false);
    expect(out).toContain("The old account is closed. No code was made.");
    expect(out).toContain("Somebody lost their phone");
  });

  it("676: reports closed_no_code and closed_code_unknown through onDecision after close", async () => {
    const a = await t.account();
    const statesFail: string[] = [];
    await play(["4", a.handle, "close", "q"], {
      act: { invite: async () => ({ answer: "busy" }) },
      onDecision: (s) => statesFail.push(s),
    });
    expect(statesFail.at(-1)).toBe("closed_no_code");

    const b = await t.account();
    const statesUnsure: string[] = [];
    await play(["4", b.handle, "close", "q"], {
      act: { invite: async () => ({ answer: "unsure" }) },
      onDecision: (s) => statesUnsure.push(s),
    });
    expect(statesUnsure.at(-1)).toBe("closed_code_unknown");
  });
});
