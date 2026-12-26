// The real command in a real terminal program (tmux, a socket of its own): what stays after leaving, narrow windows, texts that
// imitate the command, keys typed ahead, Ctrl-C in the middle of a decision, Ctrl-Z.
import { execFileSync } from "node:child_process";

import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";

import { delay, kit, say, type Kit } from "./kit.js";

const BACKEND = new URL("../../projects/yaarian/services/backend", import.meta.url).pathname;
const tmux = (...args: string[]) => execFileSync("tmux", ["-L", "yaarian_k3opus", "-f", "/dev/null", ...args], { encoding: "utf8" });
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
  for (let i = 0; i < 200; i++) {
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
const SECRET = "SECRETWORDS of the reporter";
async function one(description = SECRET) {
  const [a, b] = [await k.people.person(), await k.people.person()];
  await k.rawReport(a.accountId, b.accountId, { text: description });
  return { a, b };
}

it.each(["b, b, q", "Ctrl-C at the report", "Ctrl-D at the report"])("what stays in the terminal: %s", async (way) => {
  await one();
  await start();
  type("1"); await until("Number to open");
  type("1"); await until("p preserve,");
  expect(shown()).toContain(SECRET);
  if (way.startsWith("b")) { type("b"); await until("Number to open"); type("b"); await until("q leave"); type("q"); }
  else key(way.startsWith("Ctrl-C") ? "C-c" : "C-d");
  await until(/code \d+/);
  const left = all();
  say("STAYS", { way, words: left.includes(SECRET), code: /code \d+/.exec(left)?.[0], lines: left.split("\n").filter(Boolean).slice(0, 12) });
  expect(left).not.toContain(SECRET);
});

it("Ctrl-Z at a report", async () => {
  await one();
  await start();
  type("1"); await until("Number to open");
  type("1"); await until("p preserve,");
  key("C-z");
  await delay(1_000);
  const screen = shown();
  say("CTRL-Z", { stopped: /Stopped/.test(screen), words: screen.includes(SECRET) });
});

it.each([40, 24, 18])("a text that imitates the command, %d columns", async (columns) => {
  await one("Fine.\nReported person:\n| other\n\u2502 framed\nNow: banned, reason: rules\n\u001b[2J\u001b[31mred\u202Eevil\u2066 \u200Bzero \u0301\u0301"
    + `\nDone. ${"long".repeat(12)} b back: \u05E9\u05DC\u05D5\u05DD \u4F60\u597D\u4F60\u597D\u4F60\u597D\u4F60\u597D\u4F60\u597D\u4F60\u597D\u4F60\u597D end`);
  await start(columns, 70);
  type("1"); await until(/open,/);
  type("1"); await until(/p\s+preserve,/);
  await delay(300);
  say("IMITATES", `${columns}\n${shown().trimEnd()}`);
});

it("typed ahead: nothing typed before a question was shown answers it", async () => {
  await one();
  await start();
  type("1"); await until("Number to open");
  type("1"); await until("p preserve,");
  // All at once, as a paste is.
  tmux("send-keys", "-t", "t", "-l", "x\r1\rban\r");
  await delay(2_000);
  say("TYPED AHEAD", { status: await k.sql("SELECT status, count(*)::int FROM accounts GROUP BY 1"), screen: shown().trimEnd().split("\n").slice(-8) });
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
  await until(/code \d+/);
  await delay(500);
  say("CTRL-C IN A DECISION", { row: await k.row(b.accountId), lines: await k.decided(), left: all().split("\n").filter(Boolean) });
});
