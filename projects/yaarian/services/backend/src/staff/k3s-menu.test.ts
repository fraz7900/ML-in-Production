import { randomUUID } from "node:crypto";

import type { Pool } from "pg";
import { describe, expect, it } from "vitest";

import { skipDbTests } from "../test-db.js";
import { decisionsOn, type Decisions } from "./decisions.js";
import { runMenu } from "./menu.js";
import { readReport } from "./report.js";
import { readFixtures } from "./test-read-fixtures.js";

type Input = string | ((prompt: string, clear: () => void) => string | Promise<string>);
const MENU = "q leave";
const CODE_MADE = "A code was made.";
const makeCode = ["3", "no", "new", ""];
const count = (page: string, sentence: string) => page.split(sentence).length - 1;

describe.skipIf(skipDbTests)("staff command K3s menu and decision notices", () => {
  const t = readFixtures();
  const colleague = () => decisionsOn(t.pool, "s2");

  async function play(inputs: Input[], { pool = t.pool, account, width = () => 120, act }: {
    pool?: Pool; account?: string; width?: () => number; act?: Partial<Decisions>;
  } = {}) {
    const screens: string[] = [];
    let page = "";
    const clear = () => { page = ""; };
    await runMenu({
      pool, reader: { staff: "s1", ...(account ? { account } : {}) },
      retentionDays: 30, adultsOnly: false, invitationRequired: true,
      act: { ...decisionsOn(pool, "s1"), ...act },
      terminal: {
        width, clear,
        print: (lines) => { page += lines.join("\n") + "\n"; },
        ask: async (prompt) => {
          screens.push(page + prompt);
          const input = inputs.shift();
          if (input === undefined) throw new Error(`Unexpected question: ${prompt}`);
          return typeof input === "string" ? input : input(prompt, clear);
        },
      },
    });
    expect(inputs).toHaveLength(0);
    return screens;
  }

  it("762: keeps the current report without opening it twice when the sibling closes", async () => {
    const reporter = await t.account();
    const target = await t.account();
    const current = await t.report(reporter, target, { created_at: new Date(Date.now() - 20_000), text: "First report" });
    const sibling = await t.report(reporter, target, { created_at: new Date(Date.now() - 10_000), text: "Other report" });
    const pages = await play(["1", "1", async (prompt) => {
      expect(prompt).toContain("m more reports (1)");
      expect((await readReport(t.pool, { staff: "s2" }, sibling, { confirmed: true })).answer).toBe("shown");
      expect((await colleague().close(sibling, "no_breach", "Checked.")).answer).toBe("closed");
      return "m";
    }, "b", "b", "q"]);
    expect(pages[3]).toContain("First report");
    expect.soft(pages[3]).toContain("No other open report.");
    expect((await t.lines()).filter((row) => row.action === "open_report" && row.report_id === current)).toEqual([
      { action: "open_report", report_id: current },
    ]);
  });

  it("763: tells staff to look up the newest handle before asking for the word", async () => {
    const line = randomUUID();
    const old = await t.account(line, "closed");
    const newest = await t.account(line, "closed");
    const inputs: Input[] = ["4", old.handle, (prompt) => {
      if (!prompt.startsWith("Type code")) return "q";
      inputs.push("q");
      return "cancel";
    }];
    const pages = await play(inputs);
    expect.soft(pages[2]).toContain("This person has had another account since.");
    expect.soft(pages[2]).toContain("Look up this person's newest handle instead.");
    expect(pages[2]).not.toContain("Type code");
    expect(pages[2]).not.toContain(newest.handle);
    expect((await play(["4", newest.handle, "cancel", "q"]))[2]).toContain("Type code");
  });

  it("767: shows the read failure once when both the report and its list fail", async () => {
    await t.report(await t.account(), await t.account());
    let fails = 0;
    let failedReads = 0;
    const pool = { connect: async () => {
      if (fails > 0) { fails--; failedReads++; throw new Error("Read failed"); }
      return t.pool.connect();
    } } as unknown as Pool;
    const pages = await play(["1", "1", "p", "preserve", "q"], { pool, act: { preserve: async () => {
      fails = 2;
      return { answer: "already" };
    } } });
    expect(failedReads).toBe(2);
    expect(pages.at(-1)).toContain(MENU);
    expect(count(pages.at(-1)!, "It could not be read. Nothing is shown.")).toBe(1);
  });

  it("783: withdraws the restart advice after a linked successor arrives", async () => {
    const line = randomUUID();
    const reader = await t.account(line, "closed");
    const pages = await play(["1", async () => {
      await t.account(line);
      return "";
    }, "1", "b", "q"], { account: reader.id });
    const warning = "Your account is gone. Nothing could be read. Start the command again.";
    expect(pages[1]).toContain(warning);
    expect(pages[3]).toContain("Open reports:");
    expect(pages[2]).not.toContain(warning);
  });

  it("784: drops the narrow-window warning on the next Enter", async () => {
    let columns = 18;
    const pages = await play(["3", () => { columns = 120; return ""; }, "q"], { width: () => columns });
    expect(count(pages[1]!, "Window is too narrow")).toBe(1);
    expect(pages[2]).not.toContain("Window is too narrow");
  });

  it.each([false, true])("820: a missing handle keeps the decision through confirmation (clear=%s)", async (wipe) => {
    const person = await t.account();
    const pages = await play([...makeCode, "4", "nobody_here", "4", (_prompt, clear) => {
      if (wipe) clear();
      return person.handle;
    }, "cancel", "q"]);
    const missing = "No account has that handle.";
    expect(pages[6]).toContain(missing);
    expect(count(pages[6]!, CODE_MADE)).toBe(1);
    expect(pages[8]).toContain("Type close");
    expect(pages[8]).not.toContain(missing);
    expect(count(pages[8]!, CODE_MADE)).toBe(1);
  });

  it("821: describes the ban at refusal time alongside the current active status", async () => {
    const person = await t.account();
    await t.report(await t.account(), person);
    const suspend = decisionsOn(t.pool, "s1").suspend;
    const pages = await play(["1", "1", "s", async () => {
      expect((await colleague().ban(person.id, "rules")).answer).toBe("done");
      return "1";
    }, "suspend", "b", "b", "q"], { act: { suspend: async (...args) => {
      const refused = await suspend(...args);
      expect(refused.answer).toBe("banned");
      expect((await colleague().lift(person.id)).answer).toBe("done");
      return refused;
    } } });
    expect(pages[5]).toContain("Now: active");
    expect(pages[5]).toContain("The person was banned at that moment. Nothing was done.");
  });
});
