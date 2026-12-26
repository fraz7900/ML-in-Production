// The real command in a real terminal (tmux, a socket of its own): what stays on the screen and in the scrollback, Ctrl-C,
// Ctrl-Z, a closed terminal, typing ahead, a narrow window, and what the command says about the last decision.
import { execFileSync } from "node:child_process";

import { newOpaqueId } from "@yaarian/shared";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";

import { delay, kit, say, type Kit } from "./kit.js";

const BACKEND = new URL("../../../projects/yaarian/services/backend", import.meta.url).pathname;
const tmux = (...args: string[]) => execFileSync("tmux", ["-L", "yaarian_k3so_O", "-f", "/dev/null", ...args], { encoding: "utf8" });
let k: Kit;
beforeAll(async () => { k = await kit(); });
afterAll(async () => { await k?.close(); });
afterEach(() => { try { tmux("kill-server"); } catch { /* it is gone */ } });

const shown = () => tmux("capture-pane", "-p", "-t", "t");
const all = () => tmux("capture-pane", "-p", "-S", "-", "-E", "-", "-t", "t");
const left = () => all().split("\n").filter(Boolean);
const key = (...keys: string[]) => tmux("send-keys", "-t", "t", ...keys);
const text = (words: string) => tmux("send-keys", "-t", "t", "-l", words);
const type = (words: string) => { text(words); key("Enter"); };
const CODE = /\b[0-9A-Z]{4} [0-9A-Z]{4} [0-9A-Z]{4} [0-9A-Z]{4}\b/;
async function until(what: string | RegExp, from = shown) {
  for (let i = 0; i < 80; i++) {
    const screen = from();
    if (typeof what === "string" ? screen.includes(what) : what.test(screen)) return screen;
    await delay(100);
  }
  throw new Error(`never shown: ${what}\n${from()}`);
}
async function start(columns = 100, rows = 30) {
  tmux("new-session", "-d", "-s", "t", "-x", String(columns), "-y", String(rows), "-c", BACKEND, "env", "-i",
    `PATH=${process.env.PATH}`, "PS1=shell$ ", "TERM=tmux-256color", "DEPLOY_ENV=test", `DATABASE_URL=${k.suite.config.DATABASE_URL}`,
    "STAFF_NAME=s1", "bash", "--norc", "--noprofile");
  await until("shell$");
  type("node --import tsx src/staff/main.ts; echo code $?");
  await until("1 open reports");
}
const lose = async (handle: string) => {
  type("4"); await until("Type the exact handle");
  type(handle); await until("Type close to do it");
};
const command = () => Number(execFileSync("ps", ["--ppid", tmux("display", "-p", "-t", "t", "#{pane_pid}").trim(), "-o", "pid="],
  { encoding: "utf8" }).trim().split("\n")[0]);

// A report whose decision is refused, so that the command remembers "not done".
async function refusedDecision() {
  const [a, b] = [await k.people.person(), await k.people.person()];
  await k.sql(`INSERT INTO reports (id, reporter, target, context, category, created_at, retain_until)
    VALUES ($1, $2, $3, 'profile', 'other', now(), now() + interval '30 days')`, [newOpaqueId("rpt"), a.accountId, b.accountId]);
  type("1"); await until("Number to open");
  type("1"); await until("p preserve,");
  type("x"); await until("Reason:");
  type("1"); await until("Type ban");
  await k.sql("UPDATE accounts SET status = 'suspended', status_reason = 'spam' WHERE id = $1", [b.accountId]);
  type("ban"); await until("It changed meanwhile");
  type("b"); await until("Number to open");
  type("b"); await until("4 Somebody lost");
  await k.sql("DELETE FROM reports");
}

it("LAST DECISION: Ctrl-C at the code screen after a closing that was done, with a refused decision before", async () => {
  const person = await k.people.person();
  await start();
  await refusedDecision();
  await lose(person.handle);
  type("close"); await until(CODE);
  key("C-c"); await until("code 130");
  const end = left();
  say("LAST DECISION", { end, account: await k.status(person.accountId) });
  expect(await k.status(person.accountId)).toBe("closed");
  expect(end.join("\n")).not.toContain("The last decision was not done.");
});

it("CTRL-C WHILE CLOSING: the key of the account is held for a moment", async () => {
  const person = await k.people.person();
  await start();
  await lose(person.handle);
  const db = await k.suite.pool.connect();
  try {
    await db.query("BEGIN");
    await db.query("SELECT pg_advisory_xact_lock(0, (SELECT lock_seq FROM accounts WHERE id = $1)::int)", [person.accountId]);
    type("close"); await delay(800);
    key("C-c"); await delay(500);
    const waiting = left();
    await db.query("COMMIT");
    await until("code 130");
    const end = left();
    say("CTRL-C WHILE CLOSING", { waiting, end, account: await k.status(person.accountId),
      codes: (await k.sql("SELECT count(*)::int AS n FROM invitations WHERE after_account_id = $1", [person.accountId]))[0].n });
    expect(await k.status(person.accountId) === "closed" ? end.join("\n") : "The last decision").toMatch(/The last decision|not known/);
  } finally {
    await db.query("ROLLBACK");
    db.release();
  }
});

it("CODE LEFT BEHIND: after Enter, Ctrl-C, SIGTERM, Ctrl-Z and fg", async () => {
  await start(100, 12);
  type("3"); await until("account before");
  type("no"); const screen = await until(CODE);
  const code = CODE.exec(screen)![0];
  key("C-z"); await delay(1_200);
  const stopped = all().includes(code);
  type("fg"); await delay(1_200);
  const back = shown().includes(code);
  key("Enter"); await until("1 open reports");
  const entered = all().includes(code);
  type("3"); await until("account before");
  type("no"); const second = CODE.exec(await until(CODE))![0];
  key("C-c"); await delay(1_200);
  const cut = all().includes(second);
  // After Ctrl-Z the shell no longer says the code of the first command; this one is a new command.
  type("node --import tsx src/staff/main.ts; echo code $?"); await until("1 open reports");
  type("3"); await until("account before");
  type("no"); const third = CODE.exec(await until(CODE))![0];
  process.kill(command(), "SIGTERM"); await until("code 1");
  const ended = all().includes(third);
  key("Up"); await delay(300);
  say("CODE LEFT BEHIND", { stopped, back, entered, cut, ended, shellHistory: shown().includes(third) });
  expect([stopped, entered, cut, ended]).toEqual([false, false, false, false]);
  expect(back).toBe(true);
});

it("TYPED AHEAD: the word pasted with the handle, and in the pause after it", async () => {
  const person = await k.people.person();
  await start();
  type("4"); await until("Type the exact handle");
  tmux("set-buffer", `${person.handle}\nclose\nclose\n`);
  tmux("paste-buffer", "-t", "t", "-r"); await delay(1_500);
  say("PASTED WITH LF", { end: shown().split("\n").filter(Boolean).slice(-3), account: await k.status(person.accountId) });
  tmux("kill-server"); await delay(300);
  const second = await k.people.person();
  await start();
  type("4"); await until("Type the exact handle");
  tmux("set-buffer", `${second.handle}\nclose\nclose\n`);
  tmux("paste-buffer", "-t", "t"); await delay(1_500);
  say("PASTED WITH CR", { end: shown().split("\n").filter(Boolean).slice(-3), account: await k.status(second.accountId) });
  expect([await k.status(person.accountId), await k.status(second.accountId)]).toEqual(["active", "active"]);
});

it("NARROW: the window shrinks before the word, and at the code", async () => {
  const person = await k.people.person();
  await start(80, 24);
  await lose(person.handle);
  tmux("resize-window", "-t", "t", "-x", "18"); await delay(500);
  type("close"); await delay(1_500);
  say("NARROW", { screen: shown().split("\n").filter(Boolean), account: await k.status(person.accountId) });
});

it("CLOSED TERMINAL while closing", async () => {
  const person = await k.people.person();
  await start();
  await lose(person.handle);
  const pid = command();
  text("close"); key("Enter");
  tmux("kill-server"); await delay(3_000);
  let alive = true;
  try { process.kill(pid, 0); } catch { alive = false; }
  say("CLOSED TERMINAL", { alive, account: await k.status(person.accountId),
    codes: (await k.sql("SELECT count(*)::int AS n FROM invitations WHERE after_account_id = $1", [person.accountId]))[0].n });
  expect(alive).toBe(false);
});
