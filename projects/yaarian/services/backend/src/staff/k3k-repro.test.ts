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
import { runMenu } from "./menu.js";
import { readFixtures, type Account } from "./test-read-fixtures.js";

type Word = string | ((prompt: string) => Promise<string>);

describe.skipIf(skipDbTests)("Staff command K3k review reproductions", { timeout: 60_000 }, () => {
  const t = readFixtures();
  const real = () => decisionsOn(t.pool, "s1");
  const appFor = (required: boolean) => buildApp({
    config: readConfig({ ...process.env, DATABASE_URL: t.url, INVITATION_REQUIRED: String(required) }),
    pool: t.pool, redisPrefix: randomUUID(), media: idleMedia,
  });

  async function play(words: Word[], pool = t.pool, act: Partial<Decisions> = {}) {
    const pages: string[] = [];
    let lines: string[] = [];
    await runMenu({
      pool, reader: { staff: "s1" }, retentionDays: 30, adultsOnly: false, invitationRequired: true,
      act: { ...decisionsOn(pool, "s1"), ...act }, terminal: {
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

  async function close(account: Account, staff = "s1") {
    expect(await decisionsOn(t.pool, staff).closeAccount(account.id)).toEqual({ answer: "done" });
  }

  // Send the real COMMIT before dropping its acknowledgement. Match only transactions that made the chosen write.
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

  it("690: names a staff closing on the account and report without exposing the current bio", async () => {
    const reporter = await t.account();
    const target = await t.account();
    await t.sql("UPDATE accounts SET bio = 'Present bio' WHERE id = $1", [target.id]);
    await t.report(reporter, target, { bio: "Kept bio" });
    await close(target);
    const account = (await play(["4", target.handle, "back", "q"])).join("\n");
    const report = (await play(["1", "1", "b", "b", "q"])).join("\n");
    expect.soft(account).toMatch(/Closed: .*\(by us\)/);
    expect.soft(account).not.toContain("by the person");
    expect.soft(report).toMatch(/closed .*by us|we closed this account/i);
    expect.soft(report).not.toContain("The person has deleted this account.");
    expect.soft(report).toContain("Kept bio");
    expect(report).not.toContain("Present bio");
  });

  it("690: names the colleague who closed the account while confirmation was pending", async () => {
    const target = await t.account();
    const output = (await play(["4", target.handle, async () => {
      await close(target, "s2");
      return "close";
    }, "q"])).join("\n");
    expect(output).toContain("A colleague has closed this account meanwhile. Nothing was done.");
    expect(output).toContain("Somebody lost their phone");
    expect((await t.lines()).filter((line) => line.action === "close_account")).toHaveLength(1);
  });

  it("691/710: retains the uncertain code and confirmed closing over failed reads until a successful display", async () => {
    const target = await t.account();
    let lost = false;
    let offline = true;
    const pool = loseCommit("INSERT INTO invitations", () => { lost = true; }, () => lost && offline);
    const pages = await play(["4", target.handle, "close", "2", "1", "4", target.handle,
      async () => { offline = false; return "1"; }, "b", "q"], pool, { closeAccount: real().closeAccount });
    expect(lost).toBe(true);
    expect((await t.lines()).map((line) => line.action)).toEqual(expect.arrayContaining(["close_account", "invite"]));
    const menus = pages.filter((page) => page.includes("q leave"));
    expect(menus).toHaveLength(6);
    for (const page of menus.slice(1, 5)) {
      expect.soft(page).toContain("The old account is closed.");
      expect.soft(page).toContain("It is not known whether a code was made");
    }
    const successfulRead = pages.find((page) => !page.includes("q leave") && page.includes("not known"));
    expect(successfulRead).toBeDefined();
    expect(menus.at(-1)).not.toContain("not known");
    expect(pages.join("\n")).not.toContain("Invitation code (valid");
  });

  it("330: an acknowledged database write with a lost reply stays uncertain after the person deletes the account", async () => {
    const app = appFor(false);
    try {
      const people = callPeople(app, t.pool);
      const person = await people.person();
      const reporter = await t.account();
      await t.sql("UPDATE accounts SET bio = 'Present bio' WHERE id = $1", [person.accountId]);
      await t.report(reporter, { id: person.accountId, handle: person.handle });
      let lost = false;
      let deletion: number | undefined;
      const pool = loseCommit("UPDATE accounts SET bio", async () => {
        lost = true;
        deletion = (await people.send("DELETE", "/v1/account", person)).statusCode;
      });
      const output = (await play(["1", "1", "e", "empty", "b", "b", "q"], pool)).join("\n");
      expect(lost).toBe(true);
      expect(deletion).toBe(200);
      expect((await t.lines()).map((line) => line.action)).toContain("empty_bio");
      expect(output).toContain("not known");
      expect(output).not.toContain("Nothing was done.");
    } finally {
      await app.close();
    }
  });

  it("714: refuses a linked code if the displayed account was succeeded and the successor was closed", async () => {
    const account = await t.account();
    await close(account);
    const first = await real().invite(account.id, 14);
    if (first.answer !== "done") throw new Error(`Failed to prepare first code: ${first.answer}`);
    const app = appFor(true);
    try {
      const words: Word[] = ["4", account.handle, async () => {
        const joined = await app.inject({ method: "POST", url: "/v1/accounts",
          headers: { [INVITATION_HEADER]: first.code }, payload: { installId: randomUUID(), handle: account.handle,
            clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } });
        expect(joined.statusCode).toBe(201);
        const successor = RegisterResponse.parse(joined.json());
        await close({ id: successor.accountId, handle: successor.handle });
        return "code";
      }, async (prompt) => {
        if (prompt === "> ") return "q";
        expect(prompt).toContain("written it down");
        words.push("q");
        return "";
      }];
      const output = (await play(words)).join("\n");
      expect.soft(await t.sql("SELECT after_account_id FROM invitations")).toHaveLength(0);
      expect.soft(output).not.toContain("Invitation code (valid");
      expect(output).toContain("This person has had another account since. Nothing was done. Look the handle up again.");
    } finally {
      await app.close();
    }
  });

  it("693: displays a successful lift exactly once across the list and the main menu", async () => {
    const person = await t.account();
    expect((await real().ban(person.id, "rules")).answer).toBe("done");
    const output = (await play(["2", "1", "lift", "b", "q"])).join("\n");
    expect(output.match(/\bDone\./g)).toHaveLength(1);
  });

  it("694: gives the reason another report could not be shown after a decision on the first", async () => {
    const reporter = await t.account();
    const target = await t.account();
    await t.report(reporter, target, { created_at: new Date(Date.now() - 20_000) });
    const later = await t.report(reporter, await t.account(), { created_at: new Date(Date.now() - 10_000) });
    const output = (await play(["1", "1", "p", "preserve", "b", async () => {
      await t.sql("DELETE FROM reports WHERE id = $1", [later]);
      return "2";
    }, "b", "q"])).join("\n");
    expect(output).toContain("Done.");
    expect(output).toContain("That report is not there any more.");
    expect(output).not.toContain("Only the report could not be shown.");
  });

  it.each(["barred", "still_living", "not_found"] as const)("695: route after a linked-code refusal (%s)", async (answer) => {
    const person = await t.account();
    const output = (await play(["4", person.handle, "close", "q"], t.pool, {
      invite: async () => ({ answer }),
    })).join("\n");
    expect(output).toContain("The old account is closed.");
    expect(output).toContain("No code was made.");
    expect(output.includes("Look the handle up again.")).toBe(answer === "not_found");
    expect(output).not.toContain("with the same handle");
    expect((await t.lines()).map((line) => line.action)).toContain("close_account");
  });

  it("695: explains how to get a code after an intervening closing", async () => {
    const person = await t.account();
    const output = (await play(["4", person.handle, async () => {
      await close(person, "s2");
      return "close";
    }, "q"])).join("\n");
    expect(output).toContain("Look up the same handle in Somebody lost their phone and type code.");
  });

  it("320: a refused decision on a different account with the same bio never claims the text changed", async () => {
    const reporter = await t.account();
    const line = randomUUID();
    const target = await t.account(line);
    const putBio = (id: string) => t.sql("UPDATE accounts SET bio = 'Same words' WHERE id = $1", [id]);
    await putBio(target.id);
    await t.report(reporter, target);
    const output = (await play(["1", "1", "e", async () => {
      await close(target, "s2");
      const successor = await t.account(line);
      await putBio(successor.id);
      return "empty";
    }, "b", "b", "q"])).join("\n");
    expect(output).toContain("It changed meanwhile. Nothing was done.");
    expect(output).toContain("Now the bio has the same text.");
    expect(output).not.toContain("The decision is about the newer account");
    expect((await t.lines()).map((entry) => entry.action)).not.toContain("empty_bio");
  });
});
