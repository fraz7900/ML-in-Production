// T-052 E6 T4: staff are still asked when what was between the reader and these people may be erased (F-T-052-426).
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

import { eraseProfileStep } from "../safety/erase/profile-step.js";
import { skipDbTests } from "../test-db.js";
import { decisionsOn } from "./decisions.js";
import { runMenu } from "./menu.js";
import { declineReport, readReport } from "./report.js";
import { reportScreen } from "./screens.js";
import { readFixtures, type Account } from "./test-read-fixtures.js";

const QUESTION = "What was between you and these people may be erased, so we can't tell whether you knew them. "
  + "Do you want to open it? Type yes:";
const NOT_STORED = "Whether the two were friends is not stored any more.";
const backend = new URL("../../", import.meta.url).pathname;

describe.skipIf(skipDbTests)("staff are asked when what was there may be erased", { timeout: 30_000 }, () => {
  const t = readFixtures();

  // The real profile step, so that the account is as the server leaves it.
  async function erase(who: Account) {
    await t.sql(`INSERT INTO erase_line (id, line) VALUES (1, now() - interval '48 hours')
      ON CONFLICT (id) DO UPDATE SET line = EXCLUDED.line`);
    await t.sql("UPDATE accounts SET status = 'closed', closed_at = now() - interval '673 hours' WHERE id = $1", [who.id]);
    expect(await eraseProfileStep(t.pool, who.id)).toBe(true);
  }
  // As the last step will: the rows that hang on a friendship, then the row.
  const removeRows = () => t.sql("DELETE FROM consent_owners; DELETE FROM pair_notice; DELETE FROM friendships");
  // Reader, reporter and reported person, each with an older account on the same phone.
  async function people() {
    const [mine, theirs, other] = [randomUUID(), randomUUID(), randomUUID()];
    const [oldMe, me] = [await t.account(mine, "closed"), await t.account(mine)];
    const [oldBy, by] = [await t.account(theirs, "closed"), await t.account(theirs)];
    const [oldAbout, about] = [await t.account(other, "closed"), await t.account(other)];
    return { me, by, about, oldMe, oldBy, oldAbout, reader: { staff: "s1", account: me.id }, id: await t.report(by, about) };
  }

  // 700 hours: friends before the closing. 48: the clock was set back, and the closing is dated before the friendship.
  it.each([700, 48])("asks before and after the row goes (friends since %i hours ago)", async (hours) => {
    const p = await people();
    await t.friends(p.me, p.about);
    await t.friends(p.by, p.about);
    await t.sql("UPDATE friendships SET since = now() - $1 * interval '1 hour'", [hours]);
    await erase(p.about);
    expect(await readReport(t.pool, p.reader, p.id)).toEqual({ answer: "you_know_them" });
    expect(await t.shown(readReport(t.pool, p.reader, p.id, { confirmed: true })))
      .toMatchObject({ youKnowThem: true, friendship: { closed: true } });
    await removeRows();
    expect(await readReport(t.pool, p.reader, p.id)).toEqual({ answer: "cannot_tell" });
  });

  it.each([
    ["the reader's older account", "oldMe", "cannot_tell", null],
    ["the reporter", "by", "cannot_tell", "not_stored"],
    ["the reported person", "about", "cannot_tell", "not_stored"],
    ["an older account of the reporter's phone", "oldBy", "cannot_tell", "not_stored"],
    ["an older account of the reported person's phone", "oldAbout", "cannot_tell", "not_stored"],
    ["nobody", null, "shown", null],
  ] as const)("erased: %s", async (_who, key, answer, friendship) => {
    const p = await people();
    if (key) await erase(p[key]);
    expect((await readReport(t.pool, p.reader, p.id)).answer).toBe(answer);
    expect(await t.shown(readReport(t.pool, p.reader, p.id, { confirmed: true })))
      .toMatchObject({ youKnowThem: false, friendship });
    // Without an own account nothing is asked, as before.
    expect(await t.shown(readReport(t.pool, { staff: "s1" }, p.id))).toMatchObject({ youKnowThem: false, friendship });
  });

  it("keeps the first question for a report by the reader and for a block by the reader", async () => {
    const p = await people();
    await erase(p.about);
    expect(await readReport(t.pool, p.reader, await t.report(p.me, p.about))).toEqual({ answer: "you_know_them" });
    await t.block(p.me, p.about);
    expect(await readReport(t.pool, p.reader, p.id)).toEqual({ answer: "you_know_them" });
  });

  it.each([false, true])("tells nothing of a block against the reader (erased: %s)", async (erased) => {
    const p = await people();
    if (erased) await erase(p.about);
    const before = (await readReport(t.pool, p.reader, p.id)).answer;
    await t.block(p.about, p.me);
    await t.block(p.by, p.me);
    expect((await readReport(t.pool, p.reader, p.id)).answer).toBe(before);
  });

  it("asks when the row is deleted between the first and the second question", async () => {
    const p = await people();
    await erase(p.about);
    await t.friends(p.me, p.about);
    await t.friends(p.by, p.about);
    let deleted = false;
    const pool = { connect: async () => {
      const client = await t.pool.connect();
      return Object.create(client, {
        release: { value: (...args: []) => client.release(...args) },
        query: { value: async (sql: string, ...args: []) => {
          const result = await client.query(sql, ...args);
          if (!deleted && sql.includes("FROM friendships WHERE")) {
            await removeRows();
            deleted = true;
          }
          return result;
        } },
      });
    } } as unknown as typeof t.pool;
    expect(await t.shown(readReport(pool, p.reader, p.id, { confirmed: true })))
      .toMatchObject({ youKnowThem: true, friendship: "not_stored" });
    expect(deleted).toBe(true);
  });

  it.each([["yes", "open_report"], ["no", "refused"], ["", "refused"]])(
    "logs %j to the new question as to the old one", async (typed, action) => {
      const p = await people();
      await erase(p.about);
      const inputs = ["1", "1", typed, ...typed === "yes" ? ["b"] : [], "b", "q"];
      const screen: string[] = [];
      await runMenu({
        pool: t.pool, reader: p.reader, act: decisionsOn(t.pool, "s1"), adultsOnly: false, retentionDays: 30,
        terminal: {
          width: () => 80,
          clear: () => {},
          print: (lines: string[]) => screen.push(...lines),
          // An unexpected prompt ends the test: an empty answer would read the report again for ever.
          ask: async (prompt: string) => {
            screen.push(prompt);
            if (!inputs.length) throw new Error(`unexpected prompt: ${prompt}`);
            return inputs.shift()!;
          },
        },
      } as unknown as Parameters<typeof runMenu>[0]);
      expect(screen).toContain(`${QUESTION} `);
      expect(screen.includes(NOT_STORED)).toBe(typed === "yes");
      expect((await t.lines()).filter((line) => line.action !== "list")).toEqual([{ action, report_id: p.id }]);
    });

  it("writes nothing for declining a question that is not raised", async () => {
    const p = await people();
    expect(await declineReport(t.pool, p.reader, p.id)).toEqual({ answer: "not_asked" });
    expect(await t.lines()).toEqual([]);
  });

  it.each([
    ["friends", /^The two are friends since /],
    ["friends earlier", /^The two were friends from /],
    ["never friends", /^No friendship between the two is stored\.$/],
    ["erased", /^Whether the two were friends is not stored any more\.$/],
  ] as const)("says of the two: %s", async (kind, line) => {
    const p = await people();
    if (kind.startsWith("friends")) await t.friends(p.by, p.about, kind === "friends earlier");
    if (kind === "erased") await erase(p.about);
    const view = await t.shown(readReport(t.pool, { staff: "s1" }, p.id));
    expect(reportScreen(view, 80)).toContainEqual(expect.stringMatching(line));
  });

  // F-T-052-1402: emptied lists read as if the person had chosen none.
  it.each([false, true])("says of the reported account's interests what is stored (erased: %s)", async (erased) => {
    const p = await people();
    await t.sql("UPDATE accounts SET interests = '{}', languages = '{}' WHERE id = $1", [p.about.id]);
    const id = await t.report(p.by, p.about, { text: "words", bio: "Kept words." });
    if (erased) await erase(p.about);
    const view = await t.shown(readReport(t.pool, { staff: "s1" }, id));
    const screen = reportScreen(view, 80);
    expect(screen.includes("Interests and languages of the reported account: not stored any more.")).toBe(erased);
    expect(screen.some((line) => line.includes("(no text)"))).toBe(!erased);
    expect(view.keptBio).toEqual({ unframed: "Kept words." });
  });

  it.each([160, 80])("shows the new question once on a real terminal of %i columns", async (columns) => {
    const p = await people();
    await erase(p.about);
    const socket = `t052t4_${randomUUID()}`;
    const tmux = (...args: string[]) => execFileSync("tmux", ["-L", socket, "-f", "/dev/null", ...args], { encoding: "utf8" });
    const type = (line: string) => { tmux("send-keys", "-t", "t", "-l", line); tmux("send-keys", "-t", "t", "Enter"); };
    // -J joins the lines that the terminal has wrapped.
    const pane = () => tmux("capture-pane", "-p", "-J", "-t", "t");
    const waitFor = (text: string) => expect.poll(pane, { timeout: 8_000 }).toContain(text);
    tmux("new-session", "-d", "-s", "t", "-x", String(columns), "-y", "30", "-c", backend, "env", "-i",
      `PATH=${process.env.PATH}`, "TERM=tmux-256color", "DEPLOY_ENV=test", `DATABASE_URL=${t.url}`,
      `STAFF_ACCOUNT=${p.me.id}`, "STAFF_NAME=s1", "PS1=T4$ ", "bash", "--norc", "--noprofile");
    try {
      await waitFor("T4$");
      type("node --import tsx src/staff/main.ts");
      await waitFor("1 open reports");
      type("1");
      await waitFor("Number to open");
      type("1");
      await waitFor("Type yes:");
      expect(pane().split(QUESTION)).toHaveLength(2);
      type("no");
      await waitFor("Not read.");
    } finally {
      tmux("kill-server");
    }
  });
});
