// The real command in a real terminal program (tmux, a socket of its own): what stays on the screen and in the scrollback after
// every way out, at a report and at a confirmation, in a small window too; Ctrl-Z; Ctrl-C around a decision.
import { execFileSync } from "node:child_process";

import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";

import { delay, kit, say, type Kit } from "./kit.js";

const BACKEND = new URL("../../../projects/yaarian/services/backend", import.meta.url).pathname;
const tmux = (...args: string[]) => execFileSync("tmux", ["-L", "yaarian_k3so_O", "-f", "/dev/null", ...args], { encoding: "utf8" });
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


// Letters typed before Ctrl-Z: are they on the screen after `fg`, and do they count?
it("letters typed before Ctrl-Z, at a confirmation", async () => {
  const { b } = await one();
  await start();
  type("1"); await until("Number to open");
  type("1"); await until("p preserve,");
  type("s"); await until("Reason:");
  type("1"); await until("Type suspend");
  const before = shown();
  tmux("send-keys", "-t", "t", "-l", "suspend"); await delay(400);
  key("C-z"); await delay(1_200);
  const stopped = all();
  type("fg"); await delay(1_200);
  const back = shown();
  key("Enter"); await delay(1_500);
  say("FG CONFIRMATION", { before: before.split("\n").filter(Boolean), stopped: stopped.split("\n").filter(Boolean),
    back: back.split("\n").filter(Boolean), row: await k.row(b.accountId), end: left().slice(-6) });
});

it("Ctrl-Z at a report, the whole screen after fg, and Ctrl-Z twice", async () => {
  await one();
  await start();
  type("1"); await until("Number to open");
  type("1"); await until("p preserve,");
  const before = shown().trimEnd();
  key("C-z"); await delay(1_200);
  type("fg"); await delay(1_200);
  const back = shown().trimEnd();
  key("C-z"); await delay(1_200);
  const again = all().includes("SECRETWORDS");
  type("fg"); await delay(1_200);
  type("b"); await until("Number to open");
  say("FG REPORT", { same: before === back.slice(back.indexOf(before.slice(0, 20))), again, back: back.split("\n").filter(Boolean).slice(-5) });
  expect(back).toContain("SECRETWORDS");
  expect(again).toBe(false);
});
