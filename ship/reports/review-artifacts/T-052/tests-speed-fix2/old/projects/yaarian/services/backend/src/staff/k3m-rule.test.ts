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

describe.skipIf(skipDbTests)("Staff command K3m one-rule reproductions", { timeout: 60_000 }, () => {
  const t = readFixtures();
  const appFor = (required: boolean) => buildApp({
    config: readConfig({ ...process.env, DATABASE_URL: t.url, INVITATION_REQUIRED: String(required) }),
    pool: t.pool, redisPrefix: randomUUID(), media: idleMedia,
  });

  async function play(words: Word[], pool = t.pool, act: Partial<Decisions> = {},
    runtime: Pick<Session, "onDecision" | "isInterrupted"> & { account?: string; width?: number } = {}) {
    const pages: string[] = [];
    let lines: string[] = [];
    await runMenu({
      pool, reader: { staff: "s1", ...(runtime.account === undefined ? {} : { account: runtime.account }) },
      retentionDays: 30, adultsOnly: false, invitationRequired: true,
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

  function loseCommit(write: string, after: () => Promise<void> | void) {
    return { connect: async () => {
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

  it("393: empty Enter drops the found bio state while keeping what happened", async () => {
    const reporter = await t.account();
    const target = await t.account();
    await t.sql("UPDATE accounts SET bio = 'First bio' WHERE id = $1", [target.id]);
    await t.report(reporter, target);
    const pages = await play(["1", "1", "e", async () => {
      await t.sql("UPDATE accounts SET bio = 'Other bio' WHERE id = $1", [target.id]);
      return "empty";
    }, async () => {
      await t.sql("UPDATE accounts SET bio = '' WHERE id = $1", [target.id]);
      return "";
    }, "b", "b", "q"]);
    const reportScreens = pages.filter((page) => page.includes("Now:"));
    expect(reportScreens).toHaveLength(3);
    expect(reportScreens[1]).toContain("It changed meanwhile. Nothing was done.");
    expect(reportScreens[1]).toContain("Right after that, the bio had other text.");
    expect(reportScreens[2]).toContain("Bio now: none.");
    expect(reportScreens[2]).toContain("It changed meanwhile. Nothing was done.");
    expect(reportScreens[2]).not.toContain("Right after that, the bio had other text.");
  });

  it("393: empty Enter after a lost empty-bio reply keeps not known and drops stale found bio", async () => {
    const reporter = await t.account();
    const target = await t.account();
    await t.sql("UPDATE accounts SET bio = 'Original bio' WHERE id = $1", [target.id]);
    await t.report(reporter, target);
    const pool = loseCommit("UPDATE accounts SET bio", async () => {
      await t.sql("UPDATE accounts SET bio = 'Edited bio' WHERE id = $1", [target.id]);
    });
    const pages = await play(["1", "1", "e", "empty", async () => {
      await t.sql("UPDATE accounts SET bio = '' WHERE id = $1", [target.id]);
      return "";
    }, "b", "b", "q"], pool);
    const reportScreens = pages.filter((page) => page.includes("Now:"));
    expect(reportScreens).toHaveLength(3);
    expect(reportScreens[1]).toContain("It is not known whether it was done.");
    expect(reportScreens[1]).toContain("Right after that, the bio had other text.");
    expect(reportScreens[2]).toContain("Bio now: none.");
    expect(reportScreens[2]).toContain("It is not known whether it was done.");
    expect(reportScreens[2]).not.toContain("Right after that, the bio had other text.");
  });

  it("393: empty Enter in bars list drops the found standing sentence while keeping what happened", async () => {
    const person = await t.account();
    expect((await decisionsOn(t.pool, "s1").ban(person.id, "rules")).answer).toBe("done");
    const pages = await play(["2", "1", async () => {
      expect((await decisionsOn(t.pool, "s2").lift(person.id)).answer).toBe("done");
      return "lift";
    }, "", "b", "q"]);
    const barsScreens = pages.filter((page) => page.includes("Type the number of a line to lift it."));
    expect(barsScreens).toHaveLength(3);
    expect(barsScreens[1]).toContain("It changed meanwhile. Nothing was done.");
    expect(barsScreens[1]).toContain("Right after that, the person was active.");
    expect(barsScreens[2]).toContain("It changed meanwhile. Nothing was done.");
    expect(barsScreens[2]).not.toContain("Right after that, the person was active.");
  });

  it("754/394: declining another report re-reads the first without a second open_report and keeps Not read.", async () => {
    const app = appFor(false);
    try {
      const people = callPeople(app, t.pool);
      const reporter = await people.person();
      const target = await people.person();
      await t.sql("UPDATE accounts SET bio = 'Kept bio copy' WHERE id = $1", [target.accountId]);
      const firstId = await t.report(
        { id: reporter.accountId, handle: reporter.handle },
        { id: target.accountId, handle: target.handle },
      );
      await t.report(
        { id: reporter.accountId, handle: reporter.handle },
        { id: target.accountId, handle: target.handle },
      );
      await t.sql("UPDATE accounts SET bio = 'CurrentOnlyMarker' WHERE id = $1", [target.accountId]);
      const pages = await play(["1", "1", "yes", "m", async () => {
        expect((await people.send("DELETE", "/v1/account", target)).statusCode).toBe(200);
        return "no";
      }, "b", "b", "q"], t.pool, {}, { account: reporter.accountId });
      const reportScreens = pages.filter((page) => page.includes("Now:"));
      expect(reportScreens).toHaveLength(2);
      expect(reportScreens[0]).toContain("CurrentOnlyMarker");
      expect(reportScreens[1]).toContain("Not read.");
      expect(reportScreens[1]).not.toContain("CurrentOnlyMarker");
      expect(reportScreens[1]).not.toContain("Now: active");
      const opens = (await t.lines()).filter((line) => line.action === "open_report" && line.report_id === firstId);
      expect(opens).toHaveLength(1);
    } finally {
      await app.close();
    }
  });

  it("754/394: failed re-read after declining another report shows no old data and keeps Not read.", async () => {
    const reporter = await t.account();
    const target = await t.account();
    await t.sql("UPDATE accounts SET bio = 'HiddenAfterFail' WHERE id = $1", [target.id]);
    await t.report(reporter, target);
    await t.report(reporter, target);
    let offlineAfterDecline = false;
    let sawDecline = false;
    const pool = {
      connect: async () => {
        if (offlineAfterDecline) throw new Error("offline");
        const client = await t.pool.connect();
        const query = client.query.bind(client);
        return Object.create(client, {
          release: { value: client.release.bind(client) },
          query: { writable: true, value: async (sql: string, args?: unknown[]) => {
            const res = await query(sql, args);
            if (typeof sql === "string" && Array.isArray(args) && args.includes("refused")) sawDecline = true;
            if (sawDecline && typeof sql === "string" && sql === "COMMIT") offlineAfterDecline = true;
            return res;
          } },
        });
      },
    } as unknown as Pool;
    const pages = await play(["1", "1", "yes", "m", "no", "q"], pool, {}, { account: reporter.id });
    expect(sawDecline).toBe(true);
    const afterDecline = pages.slice(pages.findIndex((page) => page.includes("HiddenAfterFail")) + 1).join("\n");
    expect(afterDecline).toContain("Not read.");
    expect(afterDecline).toContain("It could not be read. Nothing is shown.");
    expect(afterDecline).not.toContain("HiddenAfterFail");
    expect(afterDecline).not.toContain("Now: active");
  });

  it("750: closedMeanwhile never promises type code when a newer closed account exists on another handle", async () => {
    const app = appFor(true);
    try {
      const a = await t.account();
      const s2 = decisionsOn(t.pool, "s2");
      const pages = await play(["4", a.handle, async () => {
        await close(a, "s2");
        const inv = await s2.invite(a.id, 14);
        if (inv.answer !== "done") throw new Error(`invite failed: ${inv.answer}`);
        const joined = await app.inject({
          method: "POST", url: "/v1/accounts",
          headers: { [INVITATION_HEADER]: inv.code },
          payload: { installId: randomUUID(), handle: "othername1", clientVersion: "1.0.0",
            acceptedTermsVersion: "2026-12-16", declaredAdult: true },
        });
        expect(joined.statusCode).toBe(201);
        const b = RegisterResponse.parse(joined.json());
        await close({ id: b.accountId, handle: b.handle }, "s2");
        return "close";
      }, "q"]);
      const output = pages.join("\n");
      expect(output).toContain("A colleague has closed this account meanwhile. Nothing was done.");
      expect(output).toContain("Look the handle up again in Somebody lost their phone.");
      expect(output).not.toContain("type code.");
    } finally {
      await app.close();
    }
  });

  it("753: the actual invitation code appears exactly once across ALL pages, with or without spaces", async () => {
    let rawCode = "";
    const real = decisionsOn(t.pool, "s1");
    const pages = await play(["3", "no", "new", "", "q"], t.pool, {
      invite: async (...args) => {
        const result = await real.invite(...args);
        if (result.answer === "done") rawCode = result.code;
        return result;
      },
    });
    expect(rawCode).not.toBe("");
    const compact = rawCode.replace(/[^A-Za-z0-9]/g, "");
    const strippedAll = pages.join("\n").replace(/[\s-]/g, "");
    const matches = strippedAll.match(new RegExp(compact, "g")) ?? [];
    expect(matches).toHaveLength(1);
    const matchingPages = pages.filter((page) => page.replace(/[\s-]/g, "").includes(compact));
    expect(matchingPages).toHaveLength(1);
    expect(matchingPages[0]).toContain("Invitation code (valid 14 days):");
  });
});
