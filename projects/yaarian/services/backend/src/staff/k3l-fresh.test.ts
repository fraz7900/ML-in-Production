import { randomUUID } from "node:crypto";
import { INVITATION_HEADER, RegisterResponse } from "@yaarian/shared";
import type { Pool } from "pg";
import { describe, expect, it } from "vitest";

import { buildApp } from "../app.js";
import { readConfig } from "../config.js";
import { idleMedia } from "../pair-lock-harness.js";
import { callPeople } from "../test-call-ends.js";
import { skipDbTests } from "../test-db.js";
import { decisionsOn, type Decisions } from "./decisions.js";
import { runMenu, type Session } from "./menu.js";
import { readFixtures, type Account } from "./test-read-fixtures.js";

type Word = string | ((prompt: string) => Promise<string>);

describe.skipIf(skipDbTests)("Staff command K3l reproductions", { timeout: 60_000 }, () => {
  const t = readFixtures();
  const real = () => decisionsOn(t.pool, "s1");
  const appFor = (required: boolean) => buildApp({
    config: readConfig({ ...process.env, DATABASE_URL: t.url, INVITATION_REQUIRED: String(required) }),
    pool: t.pool, redisPrefix: randomUUID(), media: idleMedia,
  });

  async function play(words: Word[], pool = t.pool, act: Partial<Decisions> = {},
    runtime: Pick<Session, "onDecision" | "isInterrupted"> & { width?: number } = {}) {
    const pages: string[] = [];
    let lines: string[] = [];
    await runMenu({
      pool, reader: { staff: "s1" }, retentionDays: 30, adultsOnly: false, invitationRequired: true,
      ...runtime, act: { ...decisionsOn(pool, "s1"), ...act }, terminal: {
        width: () => runtime.width ?? 80,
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

  async function close(account: Account, staff = "s1") {
    expect(await decisionsOn(t.pool, staff).closeAccount(account.id)).toEqual({ answer: "done" });
  }

  function loseCommit(write: string, after: () => Promise<void> | void, offline = () => false) {
    return { connect: async () => {
      if (offline()) throw new Error("offline after COMMIT");
      const client = await t.pool.connect();
      const query = client.query.bind(client);
      let wrote = false;
      return Object.create(client, {
        release: { value: client.release.bind(client) },
        query: { writable: true, value: async (sql: string, args?: unknown[]) => {
          const result = await query(sql, args);
          if (sql.includes(write)) wrote = true;
          if (wrote && sql === "COMMIT") {
            await after();
            throw new Error("COMMIT acknowledgement lost");
          }
          return result;
        } },
      });
    } } as unknown as Pool;
  }

  const CODE_PATTERN = /\b[0-9A-Z]{4} [0-9A-Z]{4} [0-9A-Z]{4} [0-9A-Z]{4}\b/g;

  it("743: empty Enter on an open report reads again after a colleague closes the account", async () => {
    const reporter = await t.account();
    const target = await t.account();
    await t.report(reporter, target);
    const pages = await play(["1", "1", async () => {
      await close(target, "s2");
      return "";
    }, "b", "b", "q"]);
    const reportScreens = pages.filter((page) => page.includes("Now:"));
    expect(reportScreens).toHaveLength(2);
    expect(reportScreens[0]).toContain("Now: active");
    expect(reportScreens[1]).not.toContain("Now: active");
    expect(reportScreens[1]).not.toContain("s suspend");
    expect(reportScreens[1]).not.toContain("x ban");
    expect(reportScreens[1]).toContain("Now: closed");
    expect((await t.lines()).filter((line) => line.action === "open_report")).toHaveLength(1);
  });

  it("390: empty Enter on an open report hides the current bio after the person deletes the account", async () => {
    const app = appFor(false);
    try {
      const people = callPeople(app, t.pool);
      const reporter = await people.person();
      const target = await people.person();
      await t.sql("UPDATE accounts SET bio = 'current only sentinel' WHERE id = $1", [target.accountId]);
      await t.report(
        { id: reporter.accountId, handle: reporter.handle },
        { id: target.accountId, handle: target.handle },
      );
      await t.sql("UPDATE accounts SET bio = 'later private text' WHERE id = $1", [target.accountId]);
      const pages = await play(["1", "1", async () => {
        expect((await people.send("DELETE", "/v1/account", target)).statusCode).toBe(200);
        return "";
      }, "b", "b", "q"]);
      const reportScreens = pages.filter((page) => page.includes("Now:"));
      expect(reportScreens).toHaveLength(2);
      expect(reportScreens[0]).toContain("later private text");
      expect(reportScreens[1]).not.toContain("later private text");
      expect(reportScreens[1]).not.toContain("Now: active");
      expect(reportScreens[1]).not.toContain("e empty bio");
    } finally {
      await app.close();
    }
  });

  it("743/390: a failed re-read on empty Enter shows no old data and says why", async () => {
    const reporter = await t.account();
    const target = await t.account();
    await t.sql("UPDATE accounts SET bio = 'secret bio text' WHERE id = $1", [target.id]);
    await t.report(reporter, target);
    let offline = false;
    const pool = {
      connect: async () => {
        if (offline) throw new Error("offline");
        return t.pool.connect();
      },
    } as unknown as Pool;
    const pages = await play(["1", "1", () => {
      offline = true;
      return Promise.resolve("");
    }, "q"], pool);
    const afterEnter = pages.slice(pages.findIndex((page) => page.includes("secret bio text")) + 1);
    const combined = afterEnter.join("\n");
    expect(combined).toContain("It could not be read. Nothing is shown.");
    expect(combined).not.toContain("secret bio text");
    expect(combined).not.toContain("Now: active");
  });

  it("743: the notice below the report stays through one empty Enter", async () => {
    const reporter = await t.account();
    const target = await t.account();
    await t.report(reporter, target);
    const pages = await play(["1", "1", "p", "preserve", "", "b", "b", "q"]);
    const afterPreserve = pages.filter((page) => page.includes("Now:") && page.includes("Done."));
    expect(afterPreserve).toHaveLength(2);
  });

  it("743: failed re-read on empty Enter after a decision keeps Done. and says the failure without old data", async () => {
    const reporter = await t.account();
    const target = await t.account();
    await t.sql("UPDATE accounts SET bio = 'old bio sentinel' WHERE id = $1", [target.id]);
    await t.report(reporter, target);
    let offline = false;
    const pool = {
      connect: async () => {
        if (offline) throw new Error("offline");
        return t.pool.connect();
      },
    } as unknown as Pool;
    const pages = await play(["1", "1", "p", "preserve", () => {
      offline = true;
      return Promise.resolve("");
    }, "q"], pool);
    const afterEnter = pages.slice(pages.findIndex((page) => page.includes("old bio sentinel") && page.includes("Done.")) + 1);
    const combined = afterEnter.join("\n");
    expect(combined).toContain("Done.");
    expect(combined).toContain("It could not be read. Nothing is shown.");
    expect(combined).not.toContain("Only the report could not be shown.");
    expect(combined).not.toContain("old bio sentinel");
  });

  it("740: changed-account refusal after our closing says No code was made instead of Nothing was done", async () => {
    const app = appFor(true);
    try {
      const a = await t.account();
      const s2 = decisionsOn(t.pool, "s2");
      const pages = await play(["4", a.handle, "close", "q"], t.pool, {
        invite: async (...args) => {
          const first = await s2.invite(a.id, 14);
          if (first.answer !== "done") throw new Error(`first invite failed: ${first.answer}`);
          const joined = await app.inject({
            method: "POST", url: "/v1/accounts",
            headers: { [INVITATION_HEADER]: first.code },
            payload: { installId: randomUUID(), handle: a.handle, clientVersion: "1.0.0",
              acceptedTermsVersion: "2026-12-16", declaredAdult: true },
          });
          expect(joined.statusCode).toBe(201);
          const successor = RegisterResponse.parse(joined.json());
          await close({ id: successor.accountId, handle: successor.handle }, "s2");
          return real().invite(...args);
        },
      });
      const output = pages.join("\n");
      expect(await t.sql("SELECT after_account_id FROM invitations")).toHaveLength(0);
      expect(output).toContain("The old account is closed. This person has had another account since. No code was made. Look the handle up again.");
      expect(output).not.toContain("Nothing was done.");
    } finally {
      await app.close();
    }
  });

  it("742: prints the code exactly once and not after Enter", async () => {
    const pages = await play(["3", "no", "new", "", "q"]);
    const codePage = pages.findIndex((page) => page.includes("Invitation code (valid"));
    expect(codePage).toBeGreaterThanOrEqual(0);
    expect(pages[codePage]!.match(CODE_PATTERN)).toHaveLength(1);
    const afterEnter = pages.slice(codePage + 1).join("\n");
    expect(afterEnter.match(CODE_PATTERN) ?? []).toHaveLength(0);
    expect(afterEnter).toContain("A code was made.");
  });

  it("742: shows and stores 14 days for a plain invitation code", async () => {
    const before = Date.now();
    const pages = await play(["3", "no", "new", "", "q"]);
    const output = pages.join("\n");
    expect(output).toContain("Invitation code (valid 14 days):");
    const rows = await t.sql("SELECT expires_at FROM invitations");
    expect(rows).toHaveLength(1);
    const days = (new Date(String(rows[0]!.expires_at)).getTime() - before) / 86_400_000;
    expect(days).toBeGreaterThan(13.9);
    expect(days).toBeLessThan(14.1);
  });

  it("742: keeps the plain code sentence across a failed reading until a reading is shown", async () => {
    let offline = false;
    const pool = {
      connect: async () => {
        if (offline) throw new Error("offline");
        return t.pool.connect();
      },
    } as unknown as Pool;
    const pages = await play(["3", "no", "new", async () => {
      offline = true;
      return "";
    }, "2", async () => {
      offline = false;
      return "1";
    }, "b", "q"], pool);
    const menus = pages.filter((page) => page.includes("q leave"));
    expect(menus).toHaveLength(4);
    expect(menus[1]).toContain("A code was made.");
    expect(menus[2]).toContain("A code was made.");
    expect(menus[2]).toContain("It could not be read. Nothing is shown.");
    const listPage = pages.find((page) => !page.includes("q leave") && page.includes("A code was made."));
    expect(listPage).toBeDefined();
    expect(menus[3]).not.toContain("A code was made.");
  });

  it("391: lost reply on emptying bio states the present state for a deleted account", async () => {
    const app = appFor(false);
    try {
      const people = callPeople(app, t.pool);
      const person = await people.person();
      const reporter = await t.account();
      await t.sql("UPDATE accounts SET bio = 'Present bio' WHERE id = $1", [person.accountId]);
      await t.report(reporter, { id: person.accountId, handle: person.handle });
      let lost = false;
      const pool = loseCommit("UPDATE accounts SET bio", async () => {
        lost = true;
        expect((await people.send("DELETE", "/v1/account", person)).statusCode).toBe(200);
      });
      const output = (await play(["1", "1", "e", "empty", "b", "b", "q"], pool)).join("\n");
      expect(lost).toBe(true);
      expect(output).toContain("not known");
      expect(output).toContain("The person no longer has an account.");
      expect(output).not.toContain("Nothing was done.");
    } finally {
      await app.close();
    }
  });

  it("391: lost reply on emptying bio states the present state for a living account", async () => {
    const reporter = await t.account();
    const person = await t.account();
    await t.sql("UPDATE accounts SET bio = 'Living bio' WHERE id = $1", [person.id]);
    await t.report(reporter, person);
    let lost = false;
    const pool = loseCommit("UPDATE accounts SET bio", () => { lost = true; });
    const output = (await play(["1", "1", "e", "empty", "b", "b", "q"], pool)).join("\n");
    expect(lost).toBe(true);
    expect(output).toContain("not known");
    expect(output).toContain("Right after that, the bio was empty.");
    expect(output).not.toContain("Nothing was done.");
  });
});
