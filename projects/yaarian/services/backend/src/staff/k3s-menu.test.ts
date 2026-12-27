import { randomUUID } from "node:crypto";

import type { Pool } from "pg";
import { describe, expect, it } from "vitest";

import { HttpError } from "../http.js";
import { skipDbTests } from "../test-db.js";
import { decisionsOn, type Decisions } from "./decisions.js";
import { runMenu } from "./menu.js";
import { readReport } from "./report.js";
import { readFixtures } from "./test-read-fixtures.js";

type Input = string | ((prompt: string, clear: () => void) => string | Promise<string>);
const MENU = "q leave";
const CODE_MADE = "A code was made.";
const READER_GONE = "Your account is gone. Nothing could be read. Start the command again.";
const makeCode = ["3", "no", "new", ""];
const count = (page: string, sentence: string) => page.split(sentence).length - 1;
const UNREAD = "It could not be read. Nothing is shown.";
const NO_OTHER = "No other open report.";

describe.skipIf(skipDbTests)("staff command K3s menu and decision notices", () => {
  const t = readFixtures();
  const colleague = () => decisionsOn(t.pool, "s2");

  async function pair() {
    const reporter = await t.account();
    const target = await t.account();
    const first = await t.report(reporter, target, { created_at: new Date(Date.now() - 20_000), text: "First report" });
    const other = await t.report(reporter, target, { created_at: new Date(Date.now() - 10_000), text: "Other report" });
    return { reporter, target, first, other };
  }

  async function closeReport(id: string) {
    expect((await readReport(t.pool, { staff: "s2" }, id, { confirmed: true })).answer).toBe("shown");
    expect((await colleague().close(id, "no_breach", "Checked.")).answer).toBe("closed");
  }

  async function openedReports() {
    return (await t.sql("SELECT report_id FROM staff_log WHERE staff = 's1' AND action = 'open_report' ORDER BY n"))
      .map((row) => row.report_id);
  }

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
    const issued = await play(["4", newest.handle, "code", "", "q"]);
    expect(issued[2]).toContain("Type code");
    expect(issued[3]).toContain("Invitation code (valid 14 days):");
    expect(await t.sql("SELECT after_account_id FROM invitations")).toEqual([{ after_account_id: newest.id }]);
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
    const pages = await play(["1", "", async () => {
      await t.account(line);
      return "";
    }, "1", "b", "q"], { account: reader.id });
    expect(pages[1]).toContain(READER_GONE);
    expect(pages[2]).toContain(READER_GONE);
    expect(pages[3]).not.toContain(READER_GONE);
    expect(pages[4]).toContain("Open reports:");
  });

  it("783: keeps the restart advice once when the refresh is busy", async () => {
    const reader = await t.account(randomUUID(), "closed");
    let busy = false;
    let failedReads = 0;
    const pool = { connect: async () => {
      if (busy) {
        busy = false;
        failedReads++;
        throw new HttpError(503, "internal");
      }
      return t.pool.connect();
    } } as unknown as Pool;
    const pages = await play(["1", () => { busy = true; return ""; }, "q"], { account: reader.id, pool });
    expect(failedReads).toBe(1);
    expect([pages[1]!, pages[2]!].map((page) => count(page, READER_GONE))).toEqual([1, 1]);
  });

  it("784: drops the narrow-window warning on the next Enter", async () => {
    let columns = 18;
    const pages = await play(["3", () => { columns = 120; return ""; }, "q"], { width: () => columns });
    expect(count(pages[1]!, "Window is too narrow")).toBe(1);
    expect(pages[2]).not.toContain("Window is too narrow");
  });

  it("784: drops the warning when the window narrowed during confirmation", async () => {
    let columns = 120;
    const pages = await play(["3", "no", () => { columns = 18; return "new"; }, () => {
      columns = 120;
      return "";
    }, "q"], { width: () => columns });
    expect(count(pages[3]!, "Window is too narrow")).toBe(1);
    expect(pages[4]).not.toContain("Window is too narrow");
    expect(await t.sql("SELECT 1 FROM invitations")).toEqual([]);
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

  it("822: consumes the receipt after showing a found account and cancelling", async () => {
    const person = await t.account();
    const pages = await play([...makeCode, "4", person.handle, "cancel", "q"]);
    expect(pages[6]).toContain("Type close");
    expect(count(pages[6]!, CODE_MADE)).toBe(1);
    expect(pages[7]).toContain(MENU);
    expect(pages[7]).not.toContain(CODE_MADE);
  });

  it("822: keeps the receipt after cancelling a plain code", async () => {
    const pages = await play([...makeCode, "3", "no", "cancel", "q"]);
    expect(pages[6]).toContain("Type new");
    expect(count(pages[6]!, CODE_MADE)).toBe(1);
    expect(pages[7]).toContain(MENU);
    expect(count(pages[7]!, CODE_MADE)).toBe(1);
  });

  it.each([
    { finding: "823", subject: "account", inputs: ["s", "1", "suspend"] },
    { finding: "445", subject: "bio", inputs: ["e", "empty"] },
  ])("$finding: shows the warning if reading the $subject after an uncertain decision fails", async ({ inputs }) => {
    const person = await t.account();
    await t.sql("UPDATE accounts SET bio = 'Before' WHERE id = $1", [person.id]);
    await t.report(await t.account(), person);
    let armed = false;
    let failedReads = 0;
    const pool = { connect: async () => {
      if (armed) {
        armed = false;
        failedReads++;
        throw new Error("Read failed");
      }
      return t.pool.connect();
    } } as unknown as Pool;
    const unsure = async () => { armed = true; return { answer: "unsure" as const }; };
    const pages = await play(["1", "1", ...inputs, "", "b", "b", "q"], {
      pool, act: { suspend: unsure, emptyBio: unsure },
    });
    const warning = "What was true then could not be read. Look again before doing anything.";
    const [fresh, refreshed] = pages.slice(2 + inputs.length);
    expect(failedReads).toBe(1);
    expect(fresh).toContain("Now: active");
    expect(count(fresh!, warning)).toBe(1);
    expect(refreshed).not.toContain(warning);
    expect(refreshed).toContain("It is not known whether it was done.");
  });

  it("845: shows each part of the lost closing notice once on Type code", async () => {
    const person = await t.account();
    const pages = await play(["4", person.handle, "close", "4", person.handle, "cancel", "q"], {
      act: { closeAccount: async () => {
        expect((await colleague().closeAccount(person.id)).answer).toBe("done");
        return { answer: "unsure" };
      } },
    });
    expect(pages[5]).toContain("Type code");
    for (const sentence of [
      "It is not known whether it was closed.", "Look again in a minute.", "No code was made.",
      "Look the handle up again in Somebody lost their phone.",
    ]) {
      expect([pages[3]!, pages[5]!, pages[6]!].map((page) => count(page, sentence)), sentence).toEqual([1, 1, 0]);
    }
  });

  it("768(a): shows a prior staff closing in the report's decision history", async () => {
    const line = randomUUID();
    const old = await t.account(line);
    expect((await colleague().closeAccount(old.id)).answer).toBe("done");
    const current = await t.account(line);
    await t.report(await t.account(), current);
    const pages = await play(["1", "1", "b", "b", "q"]);
    expect(pages[2]).toMatch(/Earlier decisions: 1\n +[^\n]+: close_account\n/);
  });

  it("768(b): a refused first invitation write is reported as definite", async () => {
    await t.sql("ALTER TABLE invitations ADD CONSTRAINT reject_k3s_invitation CHECK (false)");
    try {
      const pages = await play(["3", "no", "new", "q"]);
      expect(pages[3]).toContain("No code was made.");
      expect(pages[3]).not.toContain("not known");
      expect(await t.sql("SELECT 1 FROM invitations")).toEqual([]);
      expect((await t.lines()).some((row) => row.action === "invite")).toBe(false);
    } finally {
      await t.sql("ALTER TABLE invitations DROP CONSTRAINT reject_k3s_invitation");
    }
  });

  it.each([
    { finding: 850, mode: "live" }, { finding: 850, mode: "busy" }, { finding: 850, mode: "hung" },
    { finding: 856, mode: "no typo" },
  ])("$finding: keeps restart advice beside the receipt until recovery ($mode)", async ({ mode }) => {
    const line = randomUUID();
    const reader = await t.account(line);
    let refresh = false;
    let hits = 0;
    const pool = { connect: async () => {
      if (refresh) {
        refresh = false;
        hits++;
        if (mode === "busy") throw new HttpError(503, "internal");
        if (mode === "hung") return new Promise<never>(() => {});
      }
      return t.pool.connect();
    } } as unknown as Pool;
    const pages = await play([...makeCode, ...(mode === "no typo" ? [] : ["4", "no_such_handle"]), async () => {
      expect((await colleague().closeAccount(reader.id)).answer).toBe("done");
      return "1";
    }, () => { refresh = true; return ""; }, "1", "", async () => { await t.account(line); return ""; }, "", "q"],
    { account: reader.id, pool });
    const menus = pages.slice(-6);
    expect(hits).toBe(1);
    expect(menus.map((page) => count(page, CODE_MADE))).toEqual([1, 1, 1, 1, 1, 1]);
    expect(menus.map((page) => count(page, READER_GONE))).toEqual([1, 1, 1, 1, 0, 0]);
  });

  it("851: a sibling that arrives before the second read is opened", async () => {
    const { reporter, target, first, other } = await pair();
    let reads = 0;
    let armed = false;
    let arrived: string | undefined;
    const pool = { connect: async () => {
      if (armed && ++reads === 2) arrived = await t.report(reporter, target, { text: "Arrived report" });
      return t.pool.connect();
    } } as unknown as Pool;
    const pages = await play(["1", "1", async () => { await closeReport(other); armed = true; return "m"; }, "b", "b", "q"], { pool });
    expect(arrived).toBeDefined();
    expect.soft(pages[3]).not.toContain(NO_OTHER);
    expect(pages[3]).toContain("Arrived report");
    expect(await openedReports()).toEqual([first, arrived]);
  });

  it("852: a failed pair read does not open the closed sibling from the old list", async () => {
    const { first, other } = await pair();
    let fail = false;
    let hits = 0;
    const pool = { connect: async () => {
      if (fail) { fail = false; hits++; throw Error("Pair lookup failed"); }
      return t.pool.connect();
    } } as unknown as Pool;
    const pages = await play(["1", "1", async () => { await closeReport(other); fail = true; return "m"; }, "b", "b", "q"], { pool });
    expect(hits).toBe(1);
    expect.soft(await openedReports()).toEqual([first]);
    expect(pages[3]).toContain(NO_OTHER);
  });

  it("857: after two refusals the next m still opens the sibling", async () => {
    const { reporter, first, other } = await pair();
    await play(["1", "1", "yes", "m", "no", "m", "no", "m", "yes", "b", "b", "q"], { account: reporter.id });
    expect(await openedReports()).toEqual([first, other]);
  });

  it("858: the list shows a single failure after both refusal reads fail", async () => {
    const { reporter } = await pair();
    let failures = 0;
    const pool = { connect: async () => {
      if (failures > 0) { failures--; throw Error("Read failed"); }
      return t.pool.connect();
    } } as unknown as Pool;
    const pages = await play(["1", "1", "yes", "m", () => { failures = 2; return "no"; }, "b", "q"],
      { account: reporter.id, pool });
    expect(failures).toBe(0);
    expect(pages[5]).toContain("Open reports:");
    expect(count(pages[5]!, UNREAD)).toBe(1);
  });

  it.each(["sibling closed", "sibling refused"])("859: keeps the decision on the report through Enter when m stays (%s)", async (mode) => {
    const { reporter, other } = await pair();
    const refuse = mode === "sibling refused";
    const pages = await play(["1", "1", ...(refuse ? ["yes"] : []), "p", "preserve", async () => {
      if (!refuse) await closeReport(other);
      return "m";
    }, ...(refuse ? ["no"] : []), "", "b", "b", "q"], {
      ...(refuse ? { account: reporter.id } : {}), act: { preserve: async () => ({ answer: "unsure" }) },
    });
    expect(pages.at(-4)).toContain(refuse ? "Not read." : NO_OTHER);
    expect(pages.at(-3)).toContain("First report");
    expect(pages.at(-2)).toContain("Open reports:");
    expect(pages.at(-1)).toContain(MENU);
    expect(pages.slice(-4).map((page) => count(page, "It is not known whether it was done. Look again in a minute.")))
      .toEqual([1, 1, 0, 0]);
  });

  it("855 newestByTime: linked invitations follow account order despite reversed closing times", async () => {
    const line = randomUUID();
    const old = await t.account(line, "closed");
    const newest = await t.account(line, "closed");
    await t.sql("UPDATE accounts SET closed_at = now() - interval '1 day' WHERE id = $1", [newest.id]);
    const inputs: Input[] = ["4", old.handle, (prompt) => {
      if (!prompt.startsWith("Type code")) return "q";
      inputs.push("q");
      return "cancel";
    }];
    expect((await play(inputs))[2]).toContain("Look up this person's newest handle instead.");
    expect((await play(["4", newest.handle, "code", "", "q"]))[3]).toContain("Invitation code (valid 14 days):");
    expect(await t.sql("SELECT after_account_id FROM invitations")).toEqual([{ after_account_id: newest.id }]);
  });

  it("855 emptyPairOpens: both reports close and m stays without opening either again", async () => {
    const { first, other } = await pair();
    const pages = await play(["1", "1", async () => { await closeReport(first); await closeReport(other); return "m"; }, "b", "b", "q"]);
    expect.soft(await openedReports()).toEqual([first]);
    expect(pages[3]).toContain(NO_OTHER);
  });

  it("855 dropsAllKept: reader recovery keeps the refused decision's answer", async () => {
    const line = randomUUID();
    const reader = await t.account(line);
    await pair();
    const pages = await play(["1", "1", "p", async () => {
      expect((await colleague().closeAccount(reader.id)).answer).toBe("done");
      return "no";
    }, "", async () => { await t.account(line); return ""; }, "", "q"], { account: reader.id });
    const menus = pages.slice(-4);
    expect(menus.map((page) => count(page, "Nothing was done."))).toEqual([1, 1, 1, 1]);
    expect(menus.map((page) => count(page, READER_GONE))).toEqual([1, 1, 0, 0]);
  });

  it("855 keepsFirstOnly: the menu keeps the decision and both different read failures", async () => {
    await pair();
    const errors: Error[] = [];
    const pool = { connect: async () => {
      const error = errors.shift();
      if (error) throw error;
      return t.pool.connect();
    } } as unknown as Pool;
    const pages = await play(["1", "1", "p", () => {
      errors.push(Error("Read failed"), new HttpError(503, "internal"));
      return "no";
    }, "", "q"], { pool });
    for (const page of pages.slice(-2)) {
      expect(page).toContain(`Nothing was done. ${UNREAD} Busy. Try again.`);
    }
  });
});
