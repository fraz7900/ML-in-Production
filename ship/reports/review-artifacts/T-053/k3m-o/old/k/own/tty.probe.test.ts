// The real command in a real terminal (tmux, a socket of its own), at this head's words.
import { execFileSync } from "node:child_process";

import { newOpaqueId } from "@yaarian/shared";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";

import { delay, kit, say, type Kit } from "../c2/kit.js";

const BACKEND = new URL("../../../../../projects/yaarian/services/backend", import.meta.url).pathname;
const socket="yaarian_k3mo_"+process.pid+"_"+Date.now();const tmux = (...args: string[]) => execFileSync("tmux", ["-L", socket, "-f", "/dev/null", ...args], { encoding: "utf8" });
let k: Kit;
beforeAll(async () => { k = await kit(); });
afterAll(async () => { await k?.close(); });
afterEach(async () => { try { tmux("kill-server"); } catch { /* it is gone */ } await delay(250); });

const shown = () => tmux("capture-pane", "-p", "-t", "t");
const all = () => tmux("capture-pane", "-p", "-S", "-", "-E", "-", "-t", "t");
const left = () => all().split("\n").filter(Boolean);
const key = (...keys: string[]) => tmux("send-keys", "-t", "t", ...keys);
const type = (words: string) => { tmux("send-keys", "-t", "t", "-l", words); key("Enter"); };
const CODE = /\b[0-9A-Z]{4} [0-9A-Z]{4} [0-9A-Z]{4} [0-9A-Z]{4}\b/;
async function until(what: string | RegExp, from = shown) {
  for (let i = 0; i < 120; i++) {
    const screen = from();
    if (typeof what === "string" ? screen.includes(what) : what.test(screen)) return screen;
    await delay(100);
  }
  throw new Error(`never shown: ${what}\n${from()}`);
}
async function start(columns = 100, rows = 30) {
  tmux("new-session", "-d", "-s", "t", "-x", String(columns), "-y", String(rows), "-c", BACKEND, "env", "-i",
    `PATH=${process.env.PATH}`, "PS1=shell$ ", "TERM=tmux-256color", "DEPLOY_ENV=test", `DATABASE_URL=${k.suite.config.DATABASE_URL}`,
    "STAFF_NAME=s1", "INVITATION_REQUIRED=true", "bash", "--norc", "--noprofile");
  await until("shell$");
  type("node --import tsx src/staff/main.ts; echo code $?");
  await until("1 open reports");
}
const lose = async (handle: string) => {
  type("4"); await until("Type the exact handle");
  type(handle); await until("Type close to do it");
};
const plain = async () => { type("3"); await until("account before"); type("no"); await until("Type new"); };
const command = () => Number(execFileSync("ps", ["--ppid", tmux("display", "-p", "-t", "t", "#{pane_pid}").trim(), "-o", "pid="],
  { encoding: "utf8" }).trim().split("\n")[0]);
const codes = async (id: string | null) => (await k.sql(id === null
  ? "SELECT count(*)::int AS n FROM invitations WHERE after_account_id IS NULL"
  : "SELECT count(*)::int AS n FROM invitations WHERE after_account_id = $1", id === null ? [] : [id]))[0].n as number;
const waits = async () => {
  for (let i = 0; i < 80; i++) {
    if ((await k.sql("SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND application_name = 'yaarian_staff' AND wait_event_type = 'Lock'")).length) return;
    await delay(50);
  }
  throw new Error(`nothing waits\n${shown()}`);
};
// Holds a lock while `during` runs; released after it.
async function held(sql: string, values: unknown[], during: () => Promise<void>) {
  const db = await k.suite.pool.connect();
  try {
    await db.query("BEGIN");
    await db.query(sql, values);
    await during();
    await db.query("COMMIT");
  } finally {
    await db.query("ROLLBACK").catch(() => undefined);
    db.release();
  }
}
const KEY = "SELECT pg_advisory_xact_lock(0, (SELECT lock_seq FROM accounts WHERE id = $1)::int)";
const cut = { "Ctrl-C": () => key("C-c"), SIGTERM: () => process.kill(command(), "SIGTERM") };
const code = { "Ctrl-C": "code 130", SIGTERM: "code 1" };

for (const how of ["Ctrl-C", "SIGTERM"] as const) {
  it(`A ${how} while the linked code is being made, after a closing`, async () => {
    const person = await k.people.person();
    await start();
    await lose(person.handle);
    // Reading the account and closing touch no row of `invitations`; making the code does.
    await held("LOCK TABLE invitations IN ACCESS EXCLUSIVE MODE", [], async () => {
      type("close"); await waits(); cut[how](); await delay(300);
    });
    await until(code[how]);
    const end = left();
    say("CODE UNSEEN, LINKED", { how, end, account: await k.status(person.accountId), codes: await codes(person.accountId) });
    expect.soft(end.some((line) => CODE.test(line))).toBe(false);
    if (await codes(person.accountId) > 0) expect.soft(end.join(" ")).toMatch(/nobody|not known|closed/i);
  });
  it(`B ${how} while a plain code is being made`, async () => {
    await start();
    const before = await codes(null);
    await plain();
    await held("LOCK TABLE invitations IN ACCESS EXCLUSIVE MODE", [], async () => {
      type("new"); await waits(); cut[how](); await delay(300);
    });
    await until(code[how]);
    say("CODE UNSEEN, PLAIN", { how, end: left(), codes: await codes(null) - before });
  });
  it(`C ${how} while closing waits`, async () => {
    const person = await k.people.person();
    await start();
    await lose(person.handle);
    await held(KEY, [person.accountId], async () => { type("close"); await waits(); cut[how](); await delay(300); });
    await until(code[how]);
    const end = left();
    say("WHILE CLOSING", { how, end, account: await k.status(person.accountId), codes: await codes(person.accountId) });
    expect(end.join(" ")).toContain("The old account is closed. No code was made.");
  });
}

async function openReport() {
  const [a, b] = [await k.people.person(), await k.people.person()];
  await k.sql(`INSERT INTO reports (id, reporter, target, context, category, created_at, retain_until)
    VALUES ($1, $2, $3, 'profile', 'other', now(), now() + interval '30 days')`, [newOpaqueId("rpt"), a.accountId, b.accountId]);
  type("1"); await until("Number to open");
  type("1"); await until("p preserve,");
  return b;
}
it("D a refused decision, then a closing that was done, then Ctrl-C at the code", async () => {
  const person = await k.people.person();
  await start();
  const b = await openReport();
  type("x"); await until("Reason:"); type("1"); await until("Type ban");
  await k.sql("UPDATE accounts SET status = 'suspended', status_reason = 'spam' WHERE id = $1", [b.accountId]);
  type("ban"); await until("It changed meanwhile");
  type("b"); await until("Number to open"); type("b"); await until("4 Somebody lost");
  await k.sql("DELETE FROM reports");
  await lose(person.handle);
  type("close"); await until(CODE);
  key("C-c"); await until("code 130");
  say("REFUSED, THEN DONE", left());
  expect(left().join(" ")).toContain("The last decision was done.");
});

it("E a decision on a report: Ctrl-C while it waits, SIGTERM at the next question, a cancelled question after it", async () => {
  await start();
  let b = await openReport();
  type("s"); await until("Reason:"); type("1"); await until("Type suspend");
  await held(KEY, [b.accountId], async () => { type("suspend"); await waits(); key("C-c"); await delay(300); });
  await until("code 130");
  say("SUSPEND CUT", { end: left(), account: await k.status(b.accountId) });
  expect(left().join(" ")).toContain("The last decision was done.");
  await k.sql("DELETE FROM reports");
  tmux("kill-server"); await delay(300);
  await start();
  b = await openReport();
  type("s"); await until("Reason:"); type("1"); await until("Type suspend");
  type("suspend"); await until("Done.");
  type("x"); await until("Reason:");
  cut.SIGTERM(); await until("code 1");
  say("DONE, THEN CUT AT THE NEXT QUESTION", { end: left(), account: await k.status(b.accountId) });
  expect(left().join(" ")).not.toContain("not done");
  await k.sql("DELETE FROM reports");
});

it("F the code: Ctrl-Z and fg, Enter, Ctrl-C, SIGTERM leave nothing; letters before Ctrl-Z are dropped", async () => {
  await start(100, 12);
  await plain(); type("new");
  const first = CODE.exec(await until(CODE))![0];
  key("C-z"); await delay(1_200);
  const stopped = all().includes(first);
  type("fg"); await delay(1_200);
  const back = shown().includes(first);
  key("Enter"); await until("1 open reports");
  const entered = all().includes(first);
  await plain(); type("new");
  const second = CODE.exec(await until(CODE))![0];
  key("C-c"); await delay(1_200);
  const cutOff = all().includes(second);
  type("node --import tsx src/staff/main.ts; echo code $?"); await until("1 open reports");
  await plain(); type("new");
  const third = CODE.exec(await until(CODE))![0];
  cut.SIGTERM(); await until("code 1");
  const ended = all().includes(third);
  say("CODE LEFT BEHIND", { stopped, back, entered, cutOff, ended });
  expect([stopped, entered, cutOff, ended, back]).toEqual([false, false, false, false, true]);
  const person = await k.people.person();
  type("node --import tsx src/staff/main.ts; echo code $?"); await until("1 open reports");
  await lose(person.handle);
  tmux("send-keys", "-t", "t", "-l", "clo"); await delay(200);
  key("C-z"); await delay(1_000); type("fg"); await until("Type close to do it");
  type("se"); await until("Nothing was done.");
  await lose(person.handle);
  tmux("send-keys", "-t", "t", "-l", "xx"); await delay(200);
  key("C-z"); await delay(1_000); type("fg"); await until("Type close to do it");
  say("AFTER FG", shown().split("\n").filter(Boolean));
  type("close"); await until(CODE);
  expect(await k.status(person.accountId)).toBe("closed");
});

it("G pasted ahead", async () => {
  const person = await k.people.person();
  await start();
  type("4"); await until("Type the exact handle");
  tmux("set-buffer", `${person.handle}\nclose\nclose\n`);
  tmux("paste-buffer", "-t", "t"); await delay(1_500);
  say("PASTED", { end: shown().split("\n").filter(Boolean).slice(-3), account: await k.status(person.accountId) });
  expect(await k.status(person.accountId)).toBe("active");
});

it("H narrow: before the word, back again, and fg while narrow at the code", async () => {
  const person = await k.people.person();
  await start(80, 24);
  await lose(person.handle);
  tmux("resize-window", "-t", "t", "-x", "18"); await delay(500);
  type("close"); await delay(1_500);
  say("NARROW", { screen: shown().split("\n").filter(Boolean), account: await k.status(person.accountId) });
  expect(await k.status(person.accountId)).toBe("active");
  tmux("resize-window", "-t", "t", "-x", "80"); await delay(300);
  key("Enter"); await delay(300);
  await lose(person.handle); type("close");
  const seen = CODE.exec(await until(CODE))![0];
  key("C-z"); await delay(1_000);
  tmux("resize-window", "-t", "t", "-x", "18"); await delay(300);
  type("fg"); await delay(1_000);
  const narrow = shown().split("\n").filter(Boolean);
  tmux("resize-window", "-t", "t", "-x", "80"); await delay(700);
  say("FG WHILE NARROW AT THE CODE", { narrow, wideAgain: shown().split("\n").filter(Boolean), codeThere: shown().includes(seen) });
});

it("J Ctrl-Z, the window made narrow, fg: at the question that repeats a bio", async () => {
  await start(80, 40);
  const b = await openReport();
  await k.sql("UPDATE accounts SET bio = $2 WHERE id = $1", [b.accountId, "I like long walks. Now: banned Done."]);
  type("b"); await until("Number to open"); type("1"); await until("empty bio");
  type("e"); await until("Type empty to do it");
  key("C-z"); await delay(1_000);
  tmux("resize-window", "-t", "t", "-x", "18"); await delay(400);
  type("fg"); await delay(1_200);
  const narrow = shown().split("\n").filter(Boolean);
  type("empty"); await delay(1_200);
  const bio = (await k.sql("SELECT bio FROM accounts WHERE id = $1", [b.accountId]))[0].bio;
  say("FG IN A WINDOW MADE NARROW MEANWHILE", { narrow, bio });
  await k.sql("DELETE FROM reports");
  expect.soft(bio).not.toBe("");
  expect.soft(narrow.join("").replace(/\s/g, "")).not.toContain("longwalks");
});

it("I the terminal is closed while closing and while the code is made", async () => {
  for (const [step, sql, values] of [["closing", KEY, true], ["code", "LOCK TABLE invitations IN ACCESS EXCLUSIVE MODE", false]] as const) {
    const person = await k.people.person();
    await start();
    await lose(person.handle);
    const pid = command();
    await held(sql, values ? [person.accountId] : [], async () => { type("close"); await waits(); tmux("kill-server"); await delay(300); });
    await delay(2_500);
    let alive = true;
    try { process.kill(pid, 0); } catch { alive = false; }
    say("CLOSED TERMINAL", { step, alive, account: await k.status(person.accountId), codes: await codes(person.accountId) });
    expect(alive).toBe(false);
  }
});
