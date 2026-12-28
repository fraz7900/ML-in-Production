import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { describe, expect, it } from "vitest";

import { skipDbTests } from "../test-db.js";
import { decisionsOn, type Decisions } from "./decisions.js";
import { runMenu, type Session } from "./menu.js";
import { readFixtures } from "./test-read-fixtures.js";

type Word = string | ((prompt: string) => Promise<string>);

describe.skipIf(skipDbTests)("Staff command K3m shown vs kept sorting", { timeout: 60_000 }, () => {
  const t = readFixtures();

  async function play(words: Word[], act: Partial<Decisions> = {},
    runtime: Pick<Session, "onDecision" | "isInterrupted"> = {}, pool: Pool = t.pool) {
    const pages: string[] = [];
    let lines: string[] = [];
    await runMenu({
      pool, reader: { staff: "s1" }, retentionDays: 30, adultsOnly: false, invitationRequired: true,
      ...runtime, act: { ...decisionsOn(pool, "s1"), ...act }, terminal: {
        width: () => 80,
        print: (printed) => { lines.push(...printed); },
        clear: () => { pages.push(lines.join("\n")); lines = []; },
        ask: async (prompt) => {
          const word = words.shift();
          if (word === undefined) throw new Error(`Unexpected question: ${prompt}`);
          return typeof word === "string" ? word : await word(prompt);
        },
      },
    });
    expect(words).toHaveLength(0);
    return [...pages, lines.join("\n")];
  }

  it("(a) ban lifted before Enter: drops 'The person was banned at that moment.' and keeps 'Nothing was done.'", async () => {
    const reporter = await t.account();
    const target = await t.account();
    await t.report(reporter, target);
    const pages = await play(["1", "1", "s", "1", "suspend", async () => {
      expect((await decisionsOn(t.pool, "s2").ban(target.id, "rules")).answer).toBe("done");
      expect((await decisionsOn(t.pool, "s2").lift(target.id)).answer).toBe("done");
      return "";
    }, "b", "b", "q"], {
      suspend: async () => ({ answer: "banned" }),
    });
    const reportScreens = pages.filter((page) => page.includes("Now:"));
    expect(reportScreens).toHaveLength(3);
    expect(reportScreens[1]).toContain("The person was banned at that moment. Nothing was done.");
    expect(reportScreens[2]).toContain("Nothing was done.");
    expect(reportScreens[2]).not.toContain("The person was banned at that moment.");
  });

  it("(b) already-closed report: drops 'The report is closed already.' on Enter and keeps 'Nothing was done.'", async () => {
    const reporter = await t.account();
    const target = await t.account();
    await t.report(reporter, target);
    const pages = await play(["1", "1", "c", "1", "Checked.", "close", "", "b", "b", "q"], {
      close: async () => ({ answer: "already_closed" }),
    });
    const reportScreens = pages.filter((page) => page.includes("Now:"));
    expect(reportScreens).toHaveLength(3);
    expect(reportScreens[1]).toContain("The report is closed already. Nothing was done.");
    expect(reportScreens[2]).toContain("Nothing was done.");
    expect(reportScreens[2]).not.toContain("The report is closed already.");
  });

  it("(c) main menu: suspended-account message is shown once and gone after Enter", async () => {
    const person = await t.account();
    expect((await decisionsOn(t.pool, "s1").suspend(person.id, "rules")).answer).toBe("done");
    const pages = await play(["4", person.handle, "", "q"]);
    const menus = pages.filter((page) => page.includes("q leave"));
    expect(menus).toHaveLength(3);
    expect(menus[1]).toContain("That account is suspended. A lost phone cannot be closed this way.");
    expect(menus[2]).not.toContain("That account is suspended.");
  });

  it("(d) in force now: 'Done.' stays after empty Enter", async () => {
    const person = await t.account();
    expect((await decisionsOn(t.pool, "s1").ban(person.id, "rules")).answer).toBe("done");
    const pages = await play(["2", "1", "lift", "", "b", "q"]);
    const barsScreens = pages.filter((page) => page.includes("Type the number of a line to lift it."));
    expect(barsScreens).toHaveLength(3);
    expect(barsScreens[1]).toContain("Done.");
    expect(barsScreens[2]).toContain("Done.");
  });

  it.each([
    {
      name: "no_living_account",
      answer: { answer: "no_living_account" as const },
      shown: "That account was closed or deleted. Nothing was done.",
      kept: "Nothing was done.",
      dropped: "That account was closed or deleted.",
    },
    {
      name: "already",
      answer: { answer: "already" as const },
      shown: "Already so. Nothing was done.",
      kept: "Nothing was done.",
      dropped: "Already so.",
    },
    {
      name: "not_found",
      answer: { answer: "not_found" as const },
      shown: "That is not there any more. Nothing was done.",
      kept: "Nothing was done.",
      dropped: "That is not there any more.",
    },
    {
      name: "bad_end",
      answer: { answer: "bad_end" as const },
      shown: "That end is not possible. Nothing was done.",
      kept: "Nothing was done.",
      dropped: "That end is not possible.",
    },
    {
      name: "call_ending",
      answer: { answer: "call_ending" as const },
      shown: "A call of this person is just being ended. Nothing was done. Try again in a few seconds. The server must be running for it.",
      kept: "Nothing was done.",
      dropped: "A call of this person is just being ended.",
    },
  ])("(e) table check on report decision %s: exact shown, state-free kept after Enter", async ({ answer, shown, kept, dropped }) => {
    const reporter = await t.account();
    const target = await t.account();
    await t.report(reporter, target);
    const pages = await play(["1", "1", "s", "1", "suspend", "", "b", "b", "q"], {
      suspend: async () => answer,
    });
    const reportScreens = pages.filter((page) => page.includes("Now:"));
    expect(reportScreens).toHaveLength(3);
    expect(reportScreens[1]).toContain(shown);
    expect(reportScreens[2]).toContain(kept);
    expect(reportScreens[2]).not.toContain(dropped);
  });

  it.each([
    {
      name: "barred",
      answer: { answer: "barred" as const },
      shown: "That account is suspended or banned. No code was made.",
      kept: "No code was made.",
      dropped: "That account is suspended or banned.",
    },
    {
      name: "still_living",
      answer: { answer: "still_living" as const },
      shown: "That person still has a living account. No code was made.",
      kept: "No code was made.",
      dropped: "That person still has a living account.",
    },
    {
      name: "not_found",
      answer: { answer: "not_found" as const },
      shown: "That account is not there any more. No code was made. Look the handle up again.",
      kept: "No code was made. Look the handle up again.",
      dropped: "That account is not there any more.",
    },
  ])("(e) table check on invite error %s: exact shown, state-free kept after Enter", async ({ answer, shown, kept, dropped }) => {
    const pages = await play(["3", "no", "new", "", "q"], {
      invite: async () => answer,
    });
    const menus = pages.filter((page) => page.includes("q leave"));
    expect(menus).toHaveLength(3);
    expect(menus[1]).toContain(shown);
    expect(menus[2]).toContain(kept);
    expect(menus[2]).not.toContain(dropped);
  });

  it("(e) table check on lostPhone closed newerStatus: shown once, dropped after Enter", async () => {
    const line = randomUUID();
    const older = await t.account(line);
    expect((await decisionsOn(t.pool, "s1").closeAccount(older.id)).answer).toBe("done");
    await t.account(line);
    const pages = await play(["4", older.handle, "", "q"]);
    const menus = pages.filter((page) => page.includes("q leave"));
    expect(menus).toHaveLength(3);
    expect(menus[1]).toContain("That account is closed, and this person already has a newer living account.");
    expect(menus[2]).not.toContain("That account is closed");
  });

  const count = (text: string, needle: string) => text.split(needle).length - 1;

  it("no duplicate: plain code then two Enters in main menu shows 'A code was made.' exactly once each", async () => {
    const pages = await play(["3", "no", "new", "", "", "", "q"]);
    const menus = pages.filter((page) => page.includes("q leave"));
    expect(menus).toHaveLength(4);
    for (const menu of menus.slice(1)) {
      expect(count(menu, "A code was made.")).toBe(1);
    }
  });

  it("no duplicate: lost phone unsure then two Enters in main menu shows 'It is not known' exactly once each", async () => {
    const person = await t.account();
    const pages = await play(["4", person.handle, "close", "", "", "q"], {
      closeAccount: async () => ({ answer: "unsure" }),
    });
    const menus = pages.filter((page) => page.includes("q leave"));
    expect(menus).toHaveLength(4);
    for (const menu of menus.slice(1)) {
      expect(count(menu, "It is not known whether it was closed.")).toBe(1);
    }
  });

  it("no duplicate: lift then failed in-force read returns to main menu with 'Done.' exactly once", async () => {
    const person = await t.account();
    expect((await decisionsOn(t.pool, "s1").ban(person.id, "rules")).answer).toBe("done");
    let offline = false;
    const pool = {
      connect: async () => {
        if (offline) throw new Error("offline");
        return t.pool.connect();
      },
    } as unknown as Pool;
    const pages = await play(["2", "1", () => {
      offline = true;
      return Promise.resolve("lift");
    }, "", "q"], { lift: decisionsOn(t.pool, "s1").lift }, {}, pool);
    const menus = pages.filter((page) => page.includes("q leave"));
    expect(menus).toHaveLength(3);
    expect(count(menus[1]!, "Done.")).toBe(1);
    expect(menus[1]).toContain("It could not be read. Nothing is shown.");
    expect(count(menus[2]!, "Done.")).toBe(1);
  });

  it("no duplicate: report decision then failed list read returns to main menu with 'Done.' exactly once", async () => {
    const reporter = await t.account();
    const target = await t.account();
    await t.report(reporter, target);
    let offline = false;
    const pool = {
      connect: async () => {
        if (offline) throw new Error("offline");
        return t.pool.connect();
      },
    } as unknown as Pool;
    const pages = await play(["1", "1", "p", "preserve", "q"], {
      preserve: async () => {
        offline = true;
        return { answer: "done" };
      },
    }, {}, pool);
    const menus = pages.filter((page) => page.includes("q leave"));
    expect(menus).toHaveLength(2);
    expect(count(menus[1]!, "Done.")).toBe(1);
    expect(menus[1]).toContain("It could not be read. Nothing is shown.");
  });

  it("no duplicate: 'Done.' stays exactly once after two Enters on report page and in force now", async () => {
    const reporter = await t.account();
    const target = await t.account();
    await t.report(reporter, target);
    const reportPages = await play(["1", "1", "p", "preserve", "", "", "b", "b", "q"]);
    const reportScreens = reportPages.filter((page) => page.includes("Now:"));
    expect(reportScreens).toHaveLength(4);
    for (const screen of reportScreens.slice(1)) {
      expect(count(screen, "Done.")).toBe(1);
    }

    const person = await t.account();
    expect((await decisionsOn(t.pool, "s1").ban(person.id, "rules")).answer).toBe("done");
    const barPages = await play(["2", "1", "lift", "", "", "b", "q"]);
    const barScreens = barPages.filter((page) => page.includes("Type the number of a line to lift it."));
    expect(barScreens).toHaveLength(4);
    for (const screen of barScreens.slice(1)) {
      expect(count(screen, "Done.")).toBe(1);
    }
  });
});
