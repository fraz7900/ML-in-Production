// The real command in a real terminal program (tmux, a socket of its own): what stays on the screen and in the scrollback after
// every way out, at a report and at a confirmation, in a small window too; Ctrl-Z; Ctrl-C around a decision.
import { execFileSync } from "node:child_process";

import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";

import { delay, kit, say, type Kit } from "./kit.js";

const BACKEND = new URL("../../../projects/yaarian/services/backend", import.meta.url).pathname;
const tmux = (...args: string[]) => execFileSync("tmux", ["-L", "yaarian_k3dopus", "-f", "/dev/null", ...args], { encoding: "utf8" });
let k: Kit;
beforeAll(async () => { k = await kit(); });
afterAll(async () => { await k?.close(); });
beforeEach(async () => { await k.empty(); });
afterEach(() => { try { tmux("kill-server"); } catch { /* it is gone */ } });

const shown = () => tmux("capture-pane", "-p", "-t", "t");
const all = () => tmux("capture-pane", "-p", "-S", "-", "-E", "-", "-t", "t");
const key = (...keys: string[]) => tmux("send-keys", "-t", "t", ...keys);
const type = (text: string) => { tmux("send-keys", "-t", "t", "-l", text); key("Enter"); };
async function until(text: string | RegExp, from = shown) {
  for (let i = 0; i < 300; i++) {
    const screen = from();
    if (typeof text === "string" ? screen.includes(text) : text.test(screen)) return screen;
    await delay(100);
  }
  throw new Error(`never shown: ${text}\n${from()}`);
}
async function start(columns = 80, rows = 40) {
  tmux("new-session", "-d", "-s", "t", "-x", String(columns), "-y", String(rows), "-c", BACKEND, "env", "-i",
    `PATH=${process.env.PATH}`, "PS1=shell$ ", "TERM=tmux-256color", "DEPLOY_ENV=test", `DATABASE_URL=${k.suite.config.DATABASE_URL}`,
    "STAFF_NAME=s1", "bash", "--norc", "--noprofile");
  await until("shell$");
  type("node --import tsx src/staff/main.ts; echo code $?");
  await until("1 open reports");
}
// The process of the command itself: the only child of the pane's shell.
const command = () => Number(execFileSync("ps", ["--ppid", tmux("display", "-p", "-t", "t", "#{pane_pid}").trim(), "-o", "pid="],
  { encoding: "utf8" }).trim().split("\n")[0]);
const SECRET = "SECRETWORDS of the reporter";
async function one(description = SECRET) {
  const [a, b] = [await k.people.person(), await k.people.person()];
  await k.rawReport(a.accountId, b.accountId, { text: description });
  return { a, b };
}
const left = () => all().split("\n").filter(Boolean);

const WAYS: Record<string, () => Promise<void> | void> = {
  "Ctrl-C": () => key("C-c"),
  "Ctrl-D": () => key("C-d"),
  "SIGTERM": () => { process.kill(command(), "SIGTERM"); },
  "SIGHUP": () => { process.kill(command(), "SIGHUP"); },
  "the database's connections cut, then b, b, q": async () => {
    await k.sql(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity
      WHERE datname = current_database() AND application_name = 'yaarian_staff'`);
    await delay(500);
    if (/code \d+/.test(all())) return;
    type("b"); await delay(700); type("b"); await delay(700); type("q");
  },
};
for (const rows of [40, 12]) it.each(Object.keys(WAYS))(`what stays, a window of ${rows} lines: %s at a report`, async (way) => {
  await one(`${SECRET}\n${Array.from({ length: 20 }, (_, i) => `SECRETLINE ${i}`).join("\n")}`);
  await start(80, rows);
  type("1"); await until("Number to open");
  type("1"); await until("p preserve,");
  expect(all()).toContain("SECRETLINE");
  await WAYS[way]!();
  await until(/code \d+/, all);
  const rest = all();
  say("STAYS", { way, rows, words: /SECRET|end_\d/.test(rest), code: /code \d+/.exec(rest)?.[0], lines: left().slice(0, 6) });
  expect(rest).not.toMatch(/SECRET|end_\d/);
});

it("what stays: Ctrl-C at a confirmation, after one that was gone back from", async () => {
  await one();
  await start();
  type("1"); await until("Number to open");
  type("1"); await until("p preserve,");
  type("s"); await until("Reason:");
  type("1"); await until("Type suspend");
  type("no"); await until("Nothing was done.");
  type("x"); await until("Reason:");
  type("1"); await until("Type ban");
  key("C-c");
  await until(/code \d+/, all);
  say("STAYS CONFIRMATION", left());
  expect(all()).not.toMatch(/SECRET|end_\d/);
});

it("Ctrl-Z at a report, and coming back", async () => {
  await one();
  await start();
  type("1"); await until("Number to open");
  type("1"); await until("p preserve,");
  key("C-z");
  await delay(1_500);
  const screen = all();
  const listeners = { stopped: /Stopped/.test(screen), words: screen.includes(SECRET) };
  type("fg"); await delay(1_000);
  key("Enter"); await delay(500);
  type("b"); await delay(1_000);
  say("CTRL-Z", { ...listeners, after: left().slice(-4) });
  expect.soft(listeners.words).toBe(false);
});

it("Ctrl-C while a decision runs", async () => {
  const { b } = await one();
  await start();
  type("1"); await until("Number to open");
  type("1"); await until("p preserve,");
  type("s"); await until("Reason:");
  type("1"); await until("Type suspend");
  await k.people.whileHeld((db) => db.query("SELECT 1 FROM accounts WHERE id = $1 FOR UPDATE", [b.accountId]),
    async () => { type("suspend"); await delay(700); }, async () => { await delay(500); key("C-c"); await delay(500); });
  await until(/code \d+/, all);
  await delay(500);
  say("CTRL-C IN A DECISION", { row: await k.row(b.accountId), lines: await k.decided(), left: left() });
  expect.soft(all()).toContain("The last decision was done.");
});

it("Ctrl-C at the confirmation of a second decision: what does the last line say?", async () => {
  const { b } = await one();
  await start();
  type("1"); await until("Number to open");
  type("1"); await until("p preserve,");
  type("p"); await until("Type preserve");
  type("preserve"); await until("Done.");
  type("x"); await until("Reason:");
  type("1"); await until("Type ban");
  key("C-c");
  await until(/code \d+/, all);
  say("CTRL-C BEFORE THE SECOND", { row: await k.row(b.accountId), left: left() });
});
