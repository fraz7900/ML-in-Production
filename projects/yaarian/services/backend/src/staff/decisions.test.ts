// T-053 K3b2: the decisions of the command, through its menu and a stand-in terminal, on the real functions.
import { describe, expect, it } from "vitest";

import { skipDbTests } from "../test-db.js";
import type { Decision } from "./decide.js";
import { decisionsOn, type Decisions } from "./decisions.js";
import { runMenu } from "./menu.js";
import { ago, readFixtures, type Account } from "./test-read-fixtures.js";

const PHONE = "33333333-3333-4333-8333-333333333333";

describe.skipIf(skipDbTests)("T-053 K3b2: the decisions of the command", { timeout: 60_000 }, () => {
  const t = readFixtures();

  interface Options { account?: string; adultsOnly?: boolean; act?: Partial<Decisions> }
  // The answers are typed in advance; what is printed or cleared is given back as one text.
  async function stand(answers: string[], { account, adultsOnly = false, act }: Options = {}) {
    const printed: string[] = [];
    await runMenu({ pool: t.pool, reader: { staff: "s1", ...account && { account } }, retentionDays: 30, adultsOnly,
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
  const row = async (who: Account) => (await t.sql(
    "SELECT status, status_reason AS reason, suspended_until AS until FROM accounts WHERE id = $1", [who.id]))[0];
  const decided = async () => (await t.lines()).map((line) => line.action)
    .filter((action) => !["list", "open_report"].includes(action));
  async function reported(fields: Record<string, unknown> = {}) {
    const [a, b] = [await t.account(), await t.account()];
    const id = await t.report(a, b, fields);
    return { a, b, id };
  }
  const open = ["1", "1"];
  const leave = ["b", "b", "q"];

  it("says what a suspension does, takes the typed word only, and says it is done", async () => {
    const { b } = await reported();
    const no = await stand([...open, "s", "1", "", ...leave]);
    expect(await row(b)).toMatchObject({ status: "active" });
    expect(no).toContain("Nothing was done.");
    const yes = await stand([...open, "s", "1", "suspend", ...leave]);
    for (const words of ["Ended calls and requests do not come back.", "until it is lifted", "Reason: our rules.",
      "The person is active now.", `\u2502 ${b.handle}`, "Done."]) expect(yes).toContain(words);
    expect(await row(b)).toEqual({ status: "suspended", reason: "rules", until: null });
    expect(await decided()).toEqual(["suspend"]);
  });

  it("bans a suspended person, saying that they are suspended now, with the reason chosen", async () => {
    const { b } = await reported();
    await t.sql("UPDATE accounts SET status = 'suspended', status_reason = 'rules' WHERE id = $1", [b.id]);
    const wrong = await stand([...open, "x", "2", "suspend", ...leave]);
    expect(wrong).toContain("Nothing was done.");
    const screen = await stand([...open, "x", "2", "ban", ...leave]);
    expect(screen).toContain("The person is suspended now.");
    expect(await row(b)).toMatchObject({ status: "banned", reason: "harassment" });
  });

  it.each(["minor_safety", "threats_or_violence", "self_harm"])("offers only our rules for %s", async (category) => {
    const { b } = await reported({ category });
    // No reason is asked: the word follows at once.
    const screen = await stand([...open, "x", "ban", ...leave]);
    expect(screen).toContain("Reason: our rules.");
    expect(screen).not.toMatch(/harassment|spam|adults/);
    expect(await row(b)).toMatchObject({ status: "banned", reason: "rules" });
  });

  it("offers adults only for danger to a child alone, and only when its setting is on", async () => {
    const child = await reported({ category: "minor_safety" });
    await stand([...open, "x", "2", "ban", ...leave], { adultsOnly: true });
    expect(await row(child.b)).toMatchObject({ reason: "adults_only" });
    await t.sql("DELETE FROM reports");
    const harm = await reported({ category: "self_harm" });
    await stand([...open, "x", "ban", ...leave], { adultsOnly: true });
    expect(await row(harm.b)).toMatchObject({ reason: "rules" });
  });

  it("does nothing for a reason that is not offered", async () => {
    const { b } = await reported();
    expect(await stand([...open, "x", "9", ...leave])).toContain("Nothing was done.");
    expect(await row(b)).toMatchObject({ status: "active" });
  });

  it("preserves a report after the typed word, and does not offer it again", async () => {
    const { id } = await reported();
    const screen = await stand([...open, "p", "preserve", ...leave]);
    expect(screen).toContain("This cannot be undone.");
    expect(await t.sql("SELECT preserved FROM reports WHERE id = $1", [id])).toEqual([{ preserved: true }]);
    expect(screen.slice(screen.indexOf("Done."))).not.toContain("p preserve");
  });

  it("lifts from what is in force, saying first whether a reporter has blocked the person", async () => {
    const { a, b } = await reported();
    await t.sql("UPDATE accounts SET status = 'banned', status_reason = 'spam' WHERE id = $1", [b.id]);
    await t.block(a, b);
    const screen = await stand(["2", "1", "lift", "b", "q"]);
    // The confirmation alone: the list above it says the same about the block.
    const before = screen.slice(screen.indexOf("Lift. The account"), screen.indexOf("Type lift"));
    expect(before).toContain("A reporter has blocked this person: yes.");
    expect(before).toContain("Friends see this person again and can write to them. Ended calls and requests do not come back.");
    expect(await row(b)).toMatchObject({ status: "active" });
    expect(screen).toContain("Done.");
  });

  it("says before a lift that a deleted account is closed for good", async () => {
    const { b } = await reported();
    await t.sql("UPDATE accounts SET status = 'banned', line_id = $2 WHERE id = $1", [b.id, PHONE]);
    await t.sql("INSERT INTO account_erasures (account_id, asked_at, due_at) VALUES ($1, now(), now())", [b.id]);
    const screen = await stand(["2", "1", "lift", "b", "q"]);
    expect(screen).toContain("Lifting closes it for good.");
    expect(await row(b)).toMatchObject({ status: "closed" });
  });

  it("makes no decision about the reader's own account", async () => {
    const me = await t.account();
    await t.sql("UPDATE accounts SET status = 'banned' WHERE id = $1", [me.id]);
    const screen = await stand(["2", "1", "b", "q"], { account: me.id });
    expect(screen).not.toContain("Type lift");
    expect(await row(me)).toMatchObject({ status: "banned" });
  });

  it("decides about the newer account of the person, and says so", async () => {
    const [a, old, now] = [await t.account(), await t.account(PHONE, "closed"), await t.account(PHONE)];
    await t.report(a, old);
    const screen = await stand([...open, "x", "1", "ban", ...leave]);
    expect(screen).toContain("The decision is about the newer account of the person.");
    expect(await row(now)).toMatchObject({ status: "banned" });
  });

  it("offers nothing against a person with no account", async () => {
    const [a, gone] = [await t.account(), await t.account(PHONE, "closed")];
    await t.report(a, gone, { created_at: ago(2) });
    const screen = await stand([...open, "s", ...leave]);
    expect(screen).toContain("p preserve");
    expect(screen).not.toMatch(/s suspend|x ban/);
  });

  it.each<[Decision["answer"], string]>([["busy", "Busy. Nothing was done. Try again."],
    ["not_stored", "It did not work. Nothing was done."], ["already", "Already so. Nothing was done."],
    ["banned", "The person was banned at that moment. Nothing was done."],
    ["no_living_account", "That account was closed or deleted. Nothing was done."],
    ["not_found", "That is not there any more. Nothing was done."],
    ["bad_end", "That end is not possible. Nothing was done."],
    ["call_ending", "A call of this person is just being ended. Nothing was done. Try again in a few seconds. "
      + "The server must be running for it."]])("says in words what %s means", async (answer, words) => {
    await reported();
    const screen = await stand([...open, "x", "1", "ban", ...leave], { act: { ban: async () => ({ answer }) } });
    expect(screen).toContain(words);
  });

  it("after unsure reads again and says what is true now", async () => {
    const { b } = await reported();
    const real = decisionsOn(t.pool, "s1");
    const screen = await stand([...open, "x", "1", "ban", ...leave], { act: { ban: async (id, reason) => {
      await real.ban(id, reason);
      return { answer: "unsure" };
    } } });
    expect(screen).toContain("It is not known whether it was done.");
    expect(screen).toContain("Right after that, the person was banned.");
    expect(await row(b)).toMatchObject({ status: "banned" });
  });

  const stored = async (id: string) =>
    (await t.sql("SELECT outcome, note, closed_by AS by FROM reports WHERE id = $1", [id]))[0];

  it("closes a report with a result and a sentence after the typed word, and does not offer it again", async () => {
    const { id } = await reported();
    const no = await stand([...open, "c", "1", "Nothing wrong there.", "", ...leave]);
    expect(await stored(id)).toMatchObject({ outcome: null });
    expect(no).toContain("Nothing was done.");
    // The report has left the list, so there is no line to go back from.
    const yes = await stand([...open, "c", "5", "Made up.", "close", "b", "b", "q"]);
    for (const words of ["This command cannot open it again.", "Result: false report.", "\u2502 Made up.", "Closed."]) {
      expect(yes).toContain(words);
    }
    expect(yes.slice(yes.lastIndexOf("Closed."))).not.toContain("c close");
    // Before the word: the sentence is shown framed in the confirmation itself.
    expect(yes.slice(yes.indexOf("Close this report."), yes.indexOf("Type close"))).toContain("\u2502 Made up.");
    expect(await stored(id)).toEqual({ outcome: "false_report", note: "Made up.", by: "s1" });
    expect(await decided()).toEqual(["close_report"]);
  });

  it.each([["no result of the list", ["9"]], ["no sentence", ["1", ""]], ["a control sign", ["1", "a\u0007b"]],
    ["more than 500 characters", ["1", "x".repeat(501)]]])("closes nothing with %s", async (_, typed) => {
    const { id } = await reported();
    const screen = await stand([...open, "c", ...typed, ...leave]);
    expect(screen).toContain("Nothing was done.");
    expect(await stored(id)).toMatchObject({ outcome: null });
  });

  it.each([["busy", "Busy. Nothing was done. Try again."], ["not_stored", "It did not work. Nothing was done."],
    ["already_closed", "The report is closed already. Nothing was done."],
    ["not_found", "That is not there any more. Nothing was done."],
    ["unsure", "Right after that, the report was not closed."]] as const)("says of a closing %s in words", async (answer, words) => {
    await reported();
    const screen = await stand([...open, "c", "1", "Seen.", "close", ...leave],
      { act: { close: async () => ({ answer }) } });
    expect(screen).toContain(words);
  });

  it("answers busy when the report is held by another writer", async () => {
    const { id } = await reported();
    await t.sql("UPDATE reports SET opened_at = now() WHERE id = $1", [id]);
    const holder = await t.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT 1 FROM reports WHERE id = $1 FOR UPDATE", [id]);
      expect(await decisionsOn(t.pool, "s1").close(id, "no_breach", "Seen.")).toEqual({ answer: "busy" });
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
    expect(await stored(id)).toMatchObject({ outcome: null });
  });

  it("answers unsure, never done, when the closing gets no answer from its COMMIT", async () => {
    const { id } = await reported();
    await t.sql("UPDATE reports SET opened_at = now() WHERE id = $1", [id]);
    await t.withFailingCommit(async () => {
      expect(await decisionsOn(t.pool, "s1").close(id, "no_breach", "Seen.")).toEqual({ answer: "unsure" });
    });
  });

  it("after an unsure preservation says whether the report is preserved", async () => {
    await reported();
    const screen = await stand([...open, "p", "preserve", ...leave],
      { act: { preserve: async () => ({ answer: "unsure" }) } });
    expect(screen).toContain("Right after that, the report was not preserved.");
  });
});
