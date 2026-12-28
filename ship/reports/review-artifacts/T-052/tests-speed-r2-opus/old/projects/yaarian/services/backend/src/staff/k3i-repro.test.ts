// T-053 K3i (T-053 K3c2 repair): red reproductions for 676, 677, 678, 679, 680, 681, 684, 685, 465.
import { describe, expect, it } from "vitest";

import { skipDbTests } from "../test-db.js";
import { decisionsOn, type Decisions } from "./decisions.js";
import { runMenu } from "./menu.js";
import { findByHandle } from "./read.js";
import { readFixtures } from "./test-read-fixtures.js";

describe.skipIf(skipDbTests)("T-053 K3i (K3c2 repair): red reproductions", { timeout: 60_000 }, () => {
  const t = readFixtures();
  const staff = { staff: "s1" };

  async function play(
    keys: Array<string | ((p: string, setW: (v: number) => void) => string | Promise<string>)>,
    opts: { act?: Partial<Decisions>; onDecision?: (s: string) => void; invitationRequired?: boolean } = {},
    initialWidth = 80,
  ) {
    let w = initialWidth;
    const out: string[] = [];
    await runMenu({
      pool: t.pool, reader: staff, retentionDays: 30, adultsOnly: false,
      act: { ...decisionsOn(t.pool, "s1"), ...opts.act },
      ...opts.onDecision && { onDecision: opts.onDecision },
      ...opts.invitationRequired !== undefined && { invitationRequired: opts.invitationRequired },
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

  it("676: closeAccount and invite report decision state through onDecision", async () => {
    const a = await t.account("11111111-1111-4111-8111-111111111111");
    const states: string[] = [];
    await play(["4", a.handle, "close", "", "q"], { onDecision: (s) => states.push(s) });
    expect(states[0]).toBe("idle");
    expect(states).toContain("running");
    expect(states.at(-1)).toBe("done");
  });

  it("677: findByHandle writes one list log line even when not found", async () => {
    await findByHandle(t.pool, staff, "no_such_handle_ever");
    const lines = await t.lines();
    expect(lines.filter((l) => l.action === "list")).toHaveLength(1);
    const a = await t.account("11111111-1111-4111-8111-111111111111");
    await findByHandle(t.pool, staff, a.handle);
    expect((await t.lines()).filter((l) => l.action === "list")).toHaveLength(2);
  });

  it("678: already-closed account shows full confirmation screen and requires word code", async () => {
    const a = await t.account("66666666-6666-4666-8666-666666666666", "closed");
    const out = await play(["4", a.handle, "code", "", "q"]);
    expect(out).toContain(a.handle);
    expect(out).toContain("Only go on if you know this person and they asked you themselves.");
    expect(out).toContain("Blocks and call restrictions carry over");
    expect(out).toContain("Type code");
  });

  it("679: plain code warns about missing blocks, requires new, and accepts y/Yes/n/NO", async () => {
    const out = await play(["3", "maybe", "NO", "new", "", "q"]);
    expect(out).toContain("A plain code brings no blocks along.");
    expect(out).toContain("Type new");
    expect(out).toContain("Invitation code");
  });

  it("680: newer barred account on line is named banned, not living", async () => {
    const line = "55555555-5555-4555-8555-555555555555";
    const old = await t.account(line, "closed");
    await t.account(line, "banned");
    const out = await play(["4", old.handle, "q"]);
    expect(out).toContain("banned");
    expect(out).not.toContain("newer living account");
  });

  it("681: plain code unsure says nobody can see it; unknown close says no code made; barred after close omits retry", async () => {
    const plain = await play(["3", "no", "new", "q"], {
      act: { invite: async () => ({ answer: "unsure" }) },
    });
    expect(plain).toContain("nobody can see it");

    const a = await t.account("11111111-1111-4111-8111-111111111111");
    const unknownClose = await play(["4", a.handle, "close", "q"], {
      act: {
        closeAccount: async () => {
          await t.sql("UPDATE accounts SET status = 'closed', closed_at = now() WHERE id = $1", [a.id]);
          return { answer: "unsure" };
        },
      },
    });
    expect(unknownClose).toContain("No code was made.");
    expect(unknownClose).toContain("Somebody lost their phone");

    const b = await t.account();
    const barredAfter = await play(["4", b.handle, "close", "q"], {
      act: { invite: async () => ({ answer: "barred" }) },
    });
    expect(barredAfter).not.toContain("You can make a linked code again");
  });

  it("684: findByHandle wraps handle as Theirs", async () => {
    const a = await t.account("11111111-1111-4111-8111-111111111111");
    const found = await findByHandle(t.pool, staff, a.handle);
    if (found.answer !== "shown") throw new Error("expected shown");
    expect(found.view.handle).toEqual({ unframed: a.handle });
  });

  it("685: INVITATION_REQUIRED off refuses linked code", async () => {
    const a = await t.account("77777777-7777-4777-8777-777777777777", "closed");
    const out = await play(["4", a.handle, "q"], { invitationRequired: false });
    expect(out).toContain("INVITATION_REQUIRED");
  });

  it("465: shrinking window while close is asked refuses closing", async () => {
    const a = await t.account("11111111-1111-4111-8111-111111111111");
    await play([
      "4", a.handle,
      (p, setW) => { expect(p).toContain("Type close"); setW(18); return "close"; },
      "q",
    ]);
    expect((await t.sql("SELECT status FROM accounts WHERE id = $1", [a.id]))[0]?.status).toBe("active");
  });
});
