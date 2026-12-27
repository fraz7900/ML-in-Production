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
import { inForce } from "./read.js";
import { readReport } from "./report.js";
import { readFixtures, type Account } from "./test-read-fixtures.js";

type Word = string | ((prompt: string) => Promise<string>);

describe.skipIf(skipDbTests)("Staff command K3k review reproductions", { timeout: 60_000 }, () => {
  const t = readFixtures();
  const real = () => decisionsOn(t.pool, "s1");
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
      expect(output).toContain("This person has had another account since. No code was made. Look the handle up again.");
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
    expect(output).toContain("Look the handle up again in Somebody lost their phone.");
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
    expect(output).toContain("Right after that, the bio had the same text.");
    expect(output).not.toContain("The decision is about the newer account");
    expect((await t.lines()).map((entry) => entry.action)).not.toContain("empty_bio");
  });

  it("696/713: distinguishes a person's own deletion from staff closing on both screens", async () => {
    const app = appFor(false);
    try {
      const people = callPeople(app, t.pool);
      const person = await people.person();
      const reporter = await t.account();
      await t.report(reporter, { id: person.accountId, handle: person.handle });
      expect((await people.send("DELETE", "/v1/account", person)).statusCode).toBe(200);
      const lookup = (await play(["4", person.handle, "back", "q"])).join("\n");
      const report = (await play(["1", "1", "b", "b", "q"])).join("\n");
      expect(lookup).toMatch(/Closed: .*\(by the person\)/);
      expect(report).toContain("The person has deleted this account.");
      expect(report).not.toContain("We closed this account.");
    } finally {
      await app.close();
    }
  });

  it.each(["suspend", "ban"] as const)("696/713: says which newer account is barred (%s)", async (action) => {
    const line = randomUUID();
    const older = await t.account(line);
    await close(older);
    const newer = await t.account(line);
    expect((await real()[action](newer.id, "rules")).answer).toBe("done");
    const out = (await play(["4", older.handle, "q"])).join("\n");
    expect(out).toContain(`newer account that is ${action === "suspend" ? "suspended" : "banned"}.`);
    expect(out).not.toContain("newer living account");
  });

  it.each(["plain", "linked", "close"] as const)("696/713: tracks the full sequence for a %s issuance", async (kind) => {
    const person = await t.account();
    if (kind === "linked") await close(person);
    const states: string[] = [];
    const words = kind === "plain" ? ["3", "no", "new", "", "q"]
      : ["4", person.handle, kind === "linked" ? "code" : "close", "", "q"];
    await play(words, t.pool, {}, { onDecision: (state) => { states.push(state); } });
    expect(states).toEqual(kind === "close" ? ["idle", "running", "done", "running", "done"] : ["idle", "running", "done"]);
  });

  it.each(["suspend", "ban", "lift", "preserve", "close", "empty"] as const)(
    "696: starts %s confirmation with idle before tracking its answer", async (kind) => {
      const person = await t.account();
      if (kind === "lift") expect((await real().ban(person.id, "rules")).answer).toBe("done");
      await t.report(await t.account(), person);
      if (kind === "empty") await t.sql("UPDATE accounts SET bio = 'Some words' WHERE id = $1", [person.id]);
      const states: string[] = [];
      const confirm = () => {
        expect(states).toEqual(["idle"]);
        return Promise.resolve(kind);
      };
      const opening: Record<typeof kind, Word[]> = {
        suspend: ["1", "1", "s", "1"], ban: ["1", "1", "x", "1"], lift: ["2", "1"],
        preserve: ["1", "1", "p"], close: ["1", "1", "c", "1", "Checked."], empty: ["1", "1", "e"],
      };
      await play([...opening[kind], confirm, "b", ...(kind === "lift" ? [] : ["b"]), "q"], t.pool, {}, {
        onDecision: (state) => { states.push(state); },
      });
      expect(states).toEqual(["idle", "running", "done"]);
    },
  );

  it("696: a pending outcome appears on a successful in-force read and is then consumed", async () => {
    const menus = await play(["3", "no", "new", "2", "b", "q"], t.pool, { invite: async () => ({ answer: "unsure" }) });
    expect(menus.filter((page) => page.includes("not known whether a code was made"))).toHaveLength(2);
    expect(menus.find((page) => page.includes("Type the number of a line to lift it.")))
      .toContain("not known whether a code was made");
    expect(menus.at(-1)).not.toContain("not known whether a code was made");
  });

  it("696: starting another write clears the previous decision's sticky sentence", async () => {
    let attempts = 0;
    const pages = await play(["3", "no", "new", "3", "no", "new", "q"], t.pool, {
      invite: async () => ({ answer: ++attempts === 1 ? "unsure" : "not_stored" }),
    });
    expect(attempts).toBe(2);
    expect(pages.join("\n")).toContain("It is not known whether a code was made");
    expect(pages.at(-1)).toContain("It did not work. No code was made.");
    expect(pages.at(-1)).not.toContain("not known whether a code was made");
  });

  it.each(["barred", "still_living", "not_found"] as const)("696: tracks the closing even when the code was refused (%s)", async (answer) => {
    const person = await t.account();
    const states: string[] = [];
    await play(["4", person.handle, "close", "q"], t.pool, { invite: async () => ({ answer }) }, {
      onDecision: (state) => { states.push(state); },
    });
    expect(states.at(-1)).toBe(answer === "not_found" ? "closed_code_lookup" : "closed_code_unavailable");
  });

  it("696: a refused decision with a thrown result is still tracked as uncertain", async () => {
    const states: string[] = [];
    await expect(play(["3", "no", "new"], t.pool, {
      invite: async () => { throw new Error("lost result"); },
    }, { onDecision: (state) => { states.push(state); } })).rejects.toThrow("lost result");
    expect(states).toEqual(["idle", "running", "not_known"]);
  });

  it("696: preserving rechecks the closed flag under the write transaction", async () => {
    const reportId = await t.report(await t.account(), await t.account());
    const out = (await play(["1", "1", "p", async () => {
      expect((await decisionsOn(t.pool, "s2").close(reportId, "no_breach", "Checked.")).answer).toBe("closed");
      return "preserve";
    }, "b", "b", "q"])).join("\n");
    expect(out).toContain("It changed meanwhile. Nothing was done.");
    expect(await t.sql("SELECT preserved FROM reports WHERE id = $1", [reportId])).toEqual([{ preserved: false }]);
  });

  it("715: does not ask to preserve after another reader closes the displayed report", async () => {
    const reportId = await t.report(await t.account(), await t.account());
    const words: Word[] = ["1", "1", async () => {
      expect((await decisionsOn(t.pool, "s2").close(reportId, "no_breach", "Checked.")).answer).toBe("closed");
      return "p";
    }, async (prompt) => {
      if (prompt.startsWith("Type preserve")) { words.unshift("b"); return "no"; }
      return "b";
    }, "b", "q"];
    const out = (await play(words)).join("\n");
    expect(out).not.toContain("Preserve this report. It is kept at least 365 days");
    expect(out).toContain("It changed meanwhile. Nothing was done.");
  });

  it("715: keeps a nonzero total on an empty in-force page", async () => {
    const person = await t.account();
    expect((await real().ban(person.id, "rules")).answer).toBe("done");
    expect(await inForce(t.pool, { staff: "s1" }, 12)).toEqual({ answer: "shown", view: { list: [], total: 1, page: 12 } });
  });

  it("332: checks the bio again before it asks for confirmation", async () => {
    const person = await t.account();
    await t.report(await t.account(), person);
    await t.sql("UPDATE accounts SET bio = 'Before' WHERE id = $1", [person.id]);
    const words: Word[] = ["1", "1", async () => {
      await t.sql("UPDATE accounts SET bio = 'After' WHERE id = $1", [person.id]);
      return "e";
    }, async (prompt) => {
      if (prompt.startsWith("Type empty")) { words.unshift("b"); return "no"; }
      return "b";
    }, "b", "q"];
    const out = (await play(words)).join("\n");
    expect(out).toContain("When it was read, the bio had other text.");
    expect(out).not.toContain("The bio that is emptied:");
  });

  it("332: frames the account handle in the bio confirmation itself", async () => {
    const person = await t.account();
    await t.report(await t.account(), person);
    await t.sql("UPDATE accounts SET bio = 'Some words' WHERE id = $1", [person.id]);
    const out = (await play(["1", "1", "e", "no", "b", "b", "q"])).join("\n");
    const question = out.slice(out.indexOf("Empty the bio of this person."));
    expect(question).toContain(`About:\n│ ${person.handle}\nThe bio that is emptied:`);
  });

  it("696: a real staff closing shows a framed handle and both dates", async () => {
    const person = await t.account();
    await close(person);
    const out = (await play(["4", person.handle, "no", "q"])).join("\n");
    expect(out).toContain(`\n│ ${person.handle}\nAccount since:`);
    expect(out).toMatch(/Closed: \d{4}-\d\d-\d\d UTC \(by us\)\./);
  });

  it("696: a successor that is already closed is not called a newer living account", async () => {
    const line = randomUUID();
    const person = await t.account(line);
    await close(person);
    await close(await t.account(line));
    const out = (await play(["4", person.handle, "no", "q"])).join("\n");
    expect(out).toContain("This person has had another account since. No code was made. Look up this person's newest handle instead.");
    expect(out).not.toContain("newer living account");
  });

  it("696: a living account with a reused handle is found after the closed handle is retired", async () => {
    const line = randomUUID();
    const person = await t.account(line);
    await close(person);
    const successor = await t.account(line);
    await expect(t.sql("UPDATE accounts SET handle = $2 WHERE id = $1", [successor.id, person.handle]))
      .rejects.toMatchObject({ code: "23505", constraint: "accounts_handle" });
    await t.sql("UPDATE accounts SET handle = 'closed.' || id WHERE id = $1", [person.id]);
    await t.sql("UPDATE accounts SET handle = $2 WHERE id = $1", [successor.id, person.handle]);
    const out = (await play(["4", person.handle, "no", "q"])).join("\n");
    expect(out).toContain("Close this account because the person lost their phone.");
    expect(out).not.toContain("This account is already closed.");
  });

  it("696: a bar during confirmation prevents any staff closing attempt", async () => {
    const person = await t.account();
    let attempts = 0;
    const out = (await play(["4", person.handle, async () => {
      expect((await real().ban(person.id, "rules")).answer).toBe("done");
      return "close";
    }, "q"], t.pool, { closeAccount: async () => { attempts++; return { answer: "barred" }; } })).join("\n");
    expect(out).toContain("That account is suspended or banned. Nothing was done.");
    expect(attempts).toBe(0);
  });

  it("696: leaving during a confirmed closing tracks that no linked code was made", async () => {
    const person = await t.account();
    const states: string[] = [];
    const out = (await play(["4", person.handle, "close", "q"], t.pool, {}, {
      isInterrupted: () => true, onDecision: (state) => { states.push(state); },
    })).join("\n");
    expect(out).toContain("The old account is closed. No code was made.");
    expect(states).toEqual(["idle", "running", "done", "closed_no_code"]);
    expect((await t.lines()).map((line) => line.action)).not.toContain("invite");
  });

  it("696: a result shown by a successful report reread is not shown again on the list", async () => {
    await t.report(await t.account(), await t.account());
    const out = (await play(["1", "1", "p", "preserve", "b", "b", "q"])).join("\n");
    expect(out.match(/\bDone\./g)).toHaveLength(1);
  });

  it("696: an uncertain lift remains visible through subsequent failed report reads", async () => {
    const person = await t.account();
    expect((await real().ban(person.id, "rules")).answer).toBe("done");
    let lost = false;
    const pool = loseCommit("UPDATE accounts", () => { lost = true; }, () => lost);
    const pages = await play(["2", "1", "lift", "1", "1", "q"], pool);
    expect(lost).toBe(true);
    expect((await t.lines()).map((line) => line.action)).toContain("lift");
    const menus = pages.filter((page) => page.includes("q leave"));
    expect(menus).toHaveLength(4);
    for (const page of menus.slice(1)) expect(page).toContain("It is not known whether it was done.");
  });

  it("696: a barred person's deletion is named at the bio reread", async () => {
    const app = appFor(false);
    try {
      const people = callPeople(app, t.pool);
      const person = await people.person();
      await t.report(await t.account(), { id: person.accountId, handle: person.handle });
      await t.sql("UPDATE accounts SET bio = 'Some words' WHERE id = $1", [person.accountId]);
      const out = (await play(["1", "1", async () => {
        expect((await real().suspend(person.accountId, "rules")).answer).toBe("done");
        expect((await people.send("DELETE", "/v1/account", person)).statusCode).toBe(200);
        return "e";
      }, "b", "b", "q"])).join("\n");
      expect(out).toContain("That account was closed or deleted. Nothing was done.");
      expect(out).not.toContain("When it was read, the bio was empty.");
      expect(out).not.toContain("The bio that is emptied:");
    } finally {
      await app.close();
    }
  });

  it.each(["own", "narrow"] as const)("696: a %s in-force line cannot be lifted", async (kind) => {
    const person = await t.account();
    expect((await real().ban(person.id, "rules")).answer).toBe("done");
    const words: Word[] = ["2", "1", async (prompt) => {
      if (prompt.startsWith("Type lift")) { words.unshift("b"); return "no"; }
      return "b";
    }, "q"];
    const out = (await play(words, t.pool, {},
      kind === "own" ? { account: person.id } : { width: 18 })).join("\n");
    expect(out).toContain(kind === "own" ? "Your own account. No decision about it is made here." : "Window is too narrow");
    expect(out).not.toContain("The account can be used again.");
    expect(out).not.toContain("Nothing was done.");
    expect((await t.lines()).map((line) => line.action)).not.toContain("lift");
  });

  it("696: explains the current suspension reason and end after an uncertain answer", async () => {
    const person = await t.account();
    await t.report(await t.account(), person);
    const until = new Date(Date.now() + 60_000).toISOString();
    const out = (await play(["1", "1", "s", "1", "suspend", "b", "b", "q"], t.pool, {
      suspend: async () => {
        await t.sql("UPDATE accounts SET status = 'suspended', status_reason = 'spam', suspended_until = $2 WHERE id = $1",
          [person.id, until]);
        return { answer: "unsure" };
      },
    })).join("\n");
    expect(out).toContain(`Right after that, the person was suspended. Reason: spam. Until: ${until.slice(0, 16).replace("T", " ")} UTC.`);
  });

  it("696: a stale preserved-report check also compares the closed flag", async () => {
    const reportId = await t.report(await t.account(), await t.account());
    expect((await readReport(t.pool, { staff: "s1" }, reportId, { confirmed: true })).answer).toBe("shown");
    expect((await real().preserve(reportId)).answer).toBe("done");
    expect((await real().close(reportId, "no_breach", "Checked.")).answer).toBe("closed");
    expect((await real().preserve(reportId, { preserved: true, closed: false })).answer).toBe("changed");
  });

  it.each(["closed sibling", "earlier account"] as const)("696: re-reads the report pair after m (%s)", async (kind) => {
    const by = await t.account();
    const line = randomUUID();
    const about = await t.account(line);
    let other = about;
    if (kind === "earlier account") {
      await close(about);
      other = await t.account(line);
    }
    await t.report(by, other, { created_at: new Date(Date.now() - 20_000), text: "First report" });
    const second = await t.report(by, about, { created_at: new Date(Date.now() - 10_000), text: "Second report" });
    const out = (await play(["1", "1", async () => {
      if (kind === "closed sibling") {
        expect((await readReport(t.pool, { staff: "s2" }, second, { confirmed: true })).answer).toBe("shown");
        expect((await decisionsOn(t.pool, "s2").close(second, "no_breach", "Checked.")).answer).toBe("closed");
      }
      return "m";
    }, "b", "b", "q"])).join("\n");
    expect(out).toContain("First report");
    expect(out.includes("Second report")).toBe(kind === "earlier account");
  });
});
