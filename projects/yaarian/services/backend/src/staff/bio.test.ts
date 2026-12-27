// T-055 slice 2: what staff see of a bio, and "empty the bio", through the menu and on the real functions.
import { describe, expect, it } from "vitest";

import { createAppPool } from "../app.js";
import { Delivery } from "../delivery.js";
import { skipDbTests } from "../test-db.js";
import { emptyBio } from "./decide.js";
import { decisionsOn, type Decisions } from "./decisions.js";
import { runMenu } from "./menu.js";
import { ago, readFixtures, type Account } from "./test-read-fixtures.js";

describe.skipIf(skipDbTests)("T-055: the bio in the staff command", { timeout: 60_000 }, () => {
  const t = readFixtures();

  async function stand(answers: string[], act: Partial<Decisions> = {}) {
    const printed: string[] = [];
    await runMenu({ pool: t.pool, reader: { staff: "s1" }, retentionDays: 30, adultsOnly: false,
      act: { ...decisionsOn(t.pool, "s1"), ...act }, terminal: {
        width: () => 80, print: (lines) => printed.push(...lines), clear: () => printed.push("<clear>"),
        ask: async (prompt) => {
          printed.push(prompt);
          const answer = answers.shift();
          if (answer === undefined) throw new Error("the stand-in was asked once more than expected");
          return answer;
        },
      } });
    expect(answers).toEqual([]);
    return printed.join("\n");
  }
  const write = (who: Account, bio: string) => t.sql("UPDATE accounts SET bio = $2 WHERE id = $1", [who.id, bio]);
  const bioOf = async (who: Account) => (await t.sql("SELECT bio FROM accounts WHERE id = $1", [who.id]))[0].bio as string;
  const emptied = () => t.sql("SELECT staff, account_id, report_id, reason FROM staff_log WHERE action = 'empty_bio'");
  async function reported(now: string, kept: string | null, context = "profile") {
    const [a, b] = [await t.account(), await t.account()];
    await write(b, now);
    const id = await t.report(a, b, { context, ...kept !== null && { bio: kept } });
    return { a, b, id };
  }
  const open = ["1", "1"];
  const leave = ["b", "b", "q"];
  const run = (accountId: string, seen: string) => emptyBio({ pool: t.pool, delivery: new Delivery(undefined) }, "s1",
    accountId, seen);

  it("shows the kept bio and the present one through the frame, and says that they differ", async () => {
    await reported("I like music.\nDone.", "Call me at night.");
    const screen = await stand([...open, ...leave]);
    for (const words of ["Bio kept with this report:", "\u2502 Call me at night.", "Bio now:", "\u2502 I like music.",
      "\u2502 Done.", "The bio now is not the one that was reported."]) expect(screen).toContain(words);
    expect(screen).not.toMatch(/^Done\.$/m);
  });

  it("says that they are the same, or that there is none", async () => {
    await reported("Same words.", "Same words.");
    expect(await stand([...open, ...leave])).toContain("The bio now is the one that was reported.");
    await t.sql("UPDATE accounts SET bio = ''");
    const gone = await stand([...open, ...leave]);
    expect(gone).toContain("Bio now: none.");
    expect(gone).toContain("The bio now is not the one that was reported.");
    expect(gone).not.toContain("empty bio");
  });

  it("shows the present bio on a report of another kind, with nothing kept", async () => {
    await reported("Hello there.", null, "chat");
    const screen = await stand([...open, ...leave]);
    expect(screen).toContain("\u2502 Hello there.");
    expect(screen).not.toContain("kept with this report");
  });

  it("shows only the kept copy of a person who deleted the account", async () => {
    const { b } = await reported("Present secret.", "Kept words.");
    await t.sql("UPDATE accounts SET status = 'suspended', status_reason = 'rules' WHERE id = $1", [b.id]);
    await t.sql("INSERT INTO account_erasures (account_id, asked_at, due_at) VALUES ($1, $2, $2)", [b.id, ago(1)]);
    const screen = await stand([...open, ...leave]);
    expect(screen).toContain("\u2502 Kept words.");
    expect(screen).toContain("Bio now: not shown.");
    expect(screen).not.toContain("Present secret.");
    expect(screen).not.toContain("empty bio");
  });

  it("empties the bio after the typed word only, keeps the copy, and writes one line about the account", async () => {
    const { b, id } = await reported("Bad words.", "Bad words.");
    expect(await stand([...open, "e", "", ...leave])).toContain("Nothing was done.");
    expect(await bioOf(b)).toBe("Bad words.");
    const screen = await stand([...open, "e", "empty", ...leave]);
    for (const words of ["e empty bio", "The person can write a new one.", "Done.", "Bio now: none."]) {
      expect(screen).toContain(words);
    }
    expect(await bioOf(b)).toBe("");
    expect(await t.sql("SELECT bio FROM reports WHERE id = $1", [id])).toEqual([{ bio: "Bad words." }]);
    expect(await emptied()).toEqual([{ staff: "s1", account_id: b.id, report_id: null, reason: null }]);
    // The next reader of the report sees that it was done once already.
    expect(await stand([...open, ...leave])).toMatch(/Earlier decisions: 1\n.*: empty bio/);
  });

  it("empties only the text that was on the screen", async () => {
    const { b } = await reported("First text.", null);
    const real = decisionsOn(t.pool, "s1");
    const screen = await stand([...open, "e", "empty", ...leave], {
      emptyBio: async (accountId, seen) => {
        await write(b, "Second text.");
        return real.emptyBio(accountId, seen);
      },
    });
    expect(screen).toContain("It changed meanwhile. Nothing was done.");
    expect(screen).toContain("Right after that, the bio had other text.");
    expect(await bioOf(b)).toBe("Second text.");
    expect(await emptied()).toEqual([]);
  });

  it("answers already, changed, not_found and no_living_account with no line", async () => {
    const closed = await t.account("44444444-4444-4444-8444-444444444444", "closed");
    const [empty, full] = [await t.account(), await t.account()];
    await write(full, "Words.");
    expect(await run(empty.id, "Words.")).toEqual({ answer: "already" });
    expect(await run(full.id, "Other words.")).toEqual({ answer: "changed" });
    expect(await run(`acct_${"z".repeat(24)}`, "Words.")).toEqual({ answer: "not_found" });
    expect(await run(closed.id, "Words.")).toEqual({ answer: "no_living_account" });
    await t.sql("INSERT INTO account_erasures (account_id, asked_at, due_at) VALUES ($1, now(), now())", [full.id]);
    expect(await run(full.id, "Words.")).toEqual({ answer: "changed" });
    expect(await bioOf(full)).toBe("Words.");
    expect(await emptied()).toEqual([]);
  });

  it("empties the bio of the newer account of the phone, and says so", async () => {
    const line = "33333333-3333-4333-8333-333333333333";
    const old = await t.account(line, "closed");
    const living = await t.account(line, "banned");
    await write(living, "Words.");
    expect(await run(old.id, "Words.")).toEqual({ answer: "done", successor: living.id });
    expect(await bioOf(living)).toBe("");
  });

  it("answers busy, unsure and not_stored, and keeps the bio when nothing was done", async () => {
    const who = await t.account();
    await write(who, "Words.");
    const other = createAppPool(t.url, 1);
    const holder = await other.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT 1 FROM accounts WHERE id = $1 FOR UPDATE", [who.id]);
      expect(await run(who.id, "Words.")).toEqual({ answer: "busy" });
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
      await other.end();
    }
    await t.sql("ALTER TABLE staff_log ADD CONSTRAINT t055_no_line CHECK (false) NOT VALID");
    try {
      expect(await run(who.id, "Words.")).toEqual({ answer: "not_stored" });
    } finally {
      await t.sql("ALTER TABLE staff_log DROP CONSTRAINT t055_no_line");
    }
    expect(await bioOf(who)).toBe("Words.");
    await t.withFailingCommit(async () => {
      expect(await run(who.id, "Words.")).toEqual({ answer: "unsure" });
    });
  });
});
