import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

import type { Pool } from "pg";
import { describe, expect, it } from "vitest";

import { skipDbTests } from "../test-db.js";
import { decisionsOn } from "./decisions.js";
import { runMenu } from "./menu.js";
import { readFixtures } from "./test-read-fixtures.js";

const CODE_MADE = "A code was made.";
const CLOSE_UNSURE = "It is not known whether it was closed.";
const LOOK_AGAIN = "Look the handle up again in Somebody lost their phone.";
const backend = new URL("../../", import.meta.url).pathname;

function expectOnce(page: string, sentence: string) {
  expect(page.split(sentence).length - 1, sentence).toBe(1);
}

type Step = readonly [prompt: string, answer: string, beforeAnswer?: (page: string, clear: () => void) => void];

describe.skipIf(skipDbTests)("staff command K3p confirmation notices", { timeout: 60_000 }, () => {
  const t = readFixtures();

  async function play(steps: Step[], pool = t.pool) {
    let page = "";
    const clear = () => { page = ""; };
    const screens: string[] = [];
    await runMenu({
      pool, reader: { staff: "s1" }, retentionDays: 30, adultsOnly: false, invitationRequired: true,
      act: decisionsOn(pool, "s1"),
      terminal: {
        width: () => 100,
        print: (lines) => { page += lines.join("\n") + "\n"; },
        clear,
        ask: async (prompt) => {
          const step = steps.shift();
          if (!step) throw new Error(`Unexpected question: ${prompt}`);
          const [expected, answer, beforeAnswer] = step;
          expect(prompt).toContain(expected);
          screens.push(page + prompt);
          beforeAnswer?.(page, clear);
          return answer;
        },
      },
    });
    expect(steps).toHaveLength(0);
    // The last answer leaves the command. Take the confirmation page immediately before that.
    return screens.at(-2)!;
  }

  const makeCode: Step[] = [
    ["> ", "3"], ["account before", "no"], ["Type new", "new"], ["written it down", ""],
  ];
  const clearReceipt: Step[2] = (page, clear) => {
    expectOnce(page, CODE_MADE);
    clear();
  };

  it("840: Type code carries the lost closing notice once when the lookup screen clears", async () => {
    const a = await t.account();
    let lost = false;
    const pool = {
      connect: async () => {
        const client = await t.pool.connect();
        const query = client.query.bind(client);
        let wrote = false;
        return Object.create(client, {
          release: { value: client.release.bind(client) },
          query: { writable: true, value: async (q: string | { text: string }, args?: unknown[]) => {
            const result = await query(q, args);
            const sql = typeof q === "string" ? q : q.text;
            if (sql.includes("INSERT INTO account_erasures")) wrote = true;
            if (wrote && sql === "COMMIT") {
              lost = true;
              throw new Error("reply lost");
            }
            return result;
          } },
        });
      },
    } as unknown as Pool;
    const page = await play([
      ["> ", "4"], ["exact handle", a.handle], ["Type close", "close"],
      ["> ", "4"], ["exact handle", a.handle, (visible, clear) => {
        expectOnce(visible, CLOSE_UNSURE);
        clear();
      }],
      ["Type code", "cancel"], ["> ", "q"],
    ], pool);
    expect(lost).toBe(true);
    expect(await t.sql("SELECT status FROM accounts WHERE id = $1", [a.id])).toEqual([{ status: "closed" }]);
    expectOnce(page, CLOSE_UNSURE);
    expectOnce(page.toLowerCase(), "no code was made.");
    expectOnce(page, LOOK_AGAIN);
  });

  it("840: Type close carries the plain code receipt once when the lookup screen clears", async () => {
    const a = await t.account();
    const page = await play([
      ...makeCode, ["> ", "4"], ["exact handle", a.handle, clearReceipt],
      ["Type close", "cancel"], ["> ", "q"],
    ]);
    expectOnce(page, CODE_MADE);
  });

  it("840: Type new carries the plain code receipt once when the question screen clears", async () => {
    const page = await play([
      ...makeCode, ["> ", "3"], ["account before", "no", clearReceipt],
      ["Type new", "cancel"], ["> ", "q"],
    ]);
    expectOnce(page, CODE_MADE);
  });

  it("840: real terminal Type close carries the plain code receipt once after fg", async () => {
    const a = await t.account();
    const socket = `k3p_tty_${process.pid}_${randomUUID().slice(0, 8)}`;
    const tmux = (...args: string[]) => execFileSync("tmux", ["-L", socket, "-f", "/dev/null", ...args], { encoding: "utf8" });
    const pane = () => tmux("capture-pane", "-p", "-t", "t");
    const send = (...args: string[]) => tmux("send-keys", "-t", "t", ...args);
    const type = (line: string) => { send("-l", line); send("Enter"); };
    const waitFor = (line: string) => expect.poll(pane, { timeout: 10_000 }).toContain(line);

    try {
      tmux("new-session", "-d", "-s", "t", "-x", "150", "-y", "40", "-c", backend, "env", "-i",
        `PATH=${process.env.PATH}`, "TERM=tmux-256color", "DEPLOY_ENV=test", `DATABASE_URL=${t.url}`,
        "INVITATION_REQUIRED=true", "STAFF_NAME=s1", "PS1=K3P$ ", "bash", "--norc", "--noprofile");
      await waitFor("K3P$");
      type("node --import tsx src/staff/main.ts");
      await waitFor("1 open reports");
      type("3");
      await waitFor("account before");
      type("no");
      await waitFor("Type new");
      type("new");
      await waitFor("Invitation code (valid 14 days):");
      send("Enter");
      await waitFor(CODE_MADE);
      type("3");
      await waitFor("account before");
      send("C-z");
      await waitFor("Stopped");
      type("fg");
      await waitFor("Press Enter to read the page again.");
      expect(pane()).not.toContain(CODE_MADE);
      send("Enter");
      await waitFor("account before");
      type("yes");
      await waitFor("Type the exact handle");
      type(a.handle);
      await waitFor("Type close to do it");
      const page = pane();
      type("cancel");
      await waitFor("1 open reports");
      type("q");
      await waitFor("K3P$");
      expectOnce(page, CODE_MADE);
    } finally {
      try { tmux("kill-server"); } catch { /* Already gone. */ }
    }
  });
});
