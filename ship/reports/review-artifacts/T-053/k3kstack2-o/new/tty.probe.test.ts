// The real command in a real terminal (tmux, socket k3ro): what is typed ahead after fg, a code in a changed window, a stop
// while something is written.
import { execFileSync } from "node:child_process";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";

import { delay, kit, say, type Kit } from "../o/c2/kit.js";

const BACKEND = new URL("../../../projects/yaarian/services/backend", import.meta.url).pathname;
const tmux = (...args: string[]) => execFileSync("tmux", ["-L", "k3ro", "-f", "/dev/null", ...args], { encoding: "utf8" });
let k: Kit;
beforeAll(async () => { k = await kit(); });
afterAll(async () => { await k?.close(); });
afterEach(async () => { try { tmux("kill-server"); } catch { /* it is gone */ } await delay(200); });
const shown = () => tmux("capture-pane", "-p", "-t", "t");
const screen = () => shown().split("\n").filter(Boolean);
const key = (...keys: string[]) => tmux("send-keys", "-t", "t", ...keys);
const type = (words: string) => { tmux("send-keys", "-t", "t", "-l", words); key("Enter"); };
const CODE = /\b[0-9A-Z]{4} [0-9A-Z]{4} [0-9A-Z]{4} [0-9A-Z]{4}\b/;
async function until(what: string | RegExp) {
  for (let i = 0; i < 120; i++) {
    const now = shown();
    if (typeof what === "string" ? now.includes(what) : what.test(now)) return now;
    await delay(50);
  }
  throw new Error(`never shown: ${what}\n${shown()}`);
}
async function start(columns = 100) {
  tmux("new-session", "-d", "-s", "t", "-x", String(columns), "-y", "30", "-c", BACKEND, "env", "-i",
    `PATH=${process.env.PATH}`, "PS1=shell$ ", "TERM=tmux-256color", "DEPLOY_ENV=test", `DATABASE_URL=${k.suite.config.DATABASE_URL}`,
    "STAFF_NAME=s1", "INVITATION_REQUIRED=true", "bash", "--norc", "--noprofile");
  await until("shell$");
  type("node --import tsx src/staff/main.ts; echo code $?");
  await until("1 open reports");
}
const lose = async (handle: string) => { type("4"); await until("Type the exact handle"); type(handle); await until("Type close to do it"); };
const resize = async (x: number) => { tmux("resize-window", "-t", "t", "-x", String(x)); await delay(200); };

// Typed in one go: `fg` and the word, before the command has drawn anything.
for (const [width, how] of [[18, "typed"], [60, "typed"], [18, "pasted"], [100, "typed"]] as const) {
  it(`T1 stopped, window ${width}, fg and the word at once (${how})`, async () => {
    const person = await k.people.person();
    await start();
    await lose(person.handle);
    key("C-z"); await until("Stopped");
    if (width !== 100) await resize(width);
    if (how === "typed") tmux("send-keys", "-t", "t", "fg", "Enter", "close", "Enter");
    else { tmux("set-buffer", "fg\nclose\n"); tmux("paste-buffer", "-t", "t"); }
    await delay(1_500);
    const status = await k.status(person.accountId);
    say("T1", { width, how, status, screen: screen().slice(-6) });
    if (width !== 100) expect(status).toBe("active");
  });
}

it("T2 the code is on the screen, Ctrl-Z, another width, fg, Enter", async () => {
  const person = await k.people.person();
  await start();
  await lose(person.handle); type("close");
  const code = CODE.exec(await until(CODE))![0];
  key("C-z"); await until("Stopped"); await resize(90);
  type("fg"); await delay(900);
  const back = screen();
  key("Enter"); await until("q leave");
  say("T2", { back, codeThere: back.join("\n").includes(code), menu: screen() });
  expect.soft(back.join("\n").includes(code) || /not (shown|seen)|nobody|new one|again/i.test([...back, ...screen()].join(" "))).toBe(true);
});

it("T3 stopped while the closing waits, narrower window, fg: are the old lines drawn again", async () => {
  const person = await k.people.person();
  await start();
  await lose(person.handle);
  const db = await k.suite.pool.connect();
  try {
    await db.query("BEGIN");
    await db.query("SELECT pg_advisory_xact_lock(0, (SELECT lock_seq FROM accounts WHERE id = $1)::int)", [person.accountId]);
    type("close"); await delay(500);
    key("C-z"); await until("Stopped"); await resize(26);
    type("fg"); await delay(400);
    say("T3 waiting", screen());
    await db.query("COMMIT");
  } finally { await db.query("ROLLBACK").catch(() => undefined); db.release(); }
  await delay(1_200);
  say("T3 after", { screen: screen(), status: await k.status(person.accountId) });
});

it("T4 stopped while the code is written, the terminal closed: is a code stored", async () => {
  const before = (await k.sql("SELECT count(*)::int AS n FROM invitations"))[0].n;
  await start();
  type("3"); await until("account before"); type("no"); await until("Type new");
  const db = await k.suite.pool.connect();
  try {
    await db.query("BEGIN"); await db.query("LOCK TABLE invitations IN SHARE MODE");
    type("new"); await delay(400);
    key("C-z"); await until("Stopped");
    await db.query("COMMIT");
  } finally { await db.query("ROLLBACK").catch(() => undefined); db.release(); }
  await delay(300);
  tmux("kill-server"); await delay(1_500);
  const now = (await k.sql("SELECT count(*)::int AS n FROM invitations"))[0].n;
  say("T4", { stored: now - before });
  expect(now - before).toBe(0);
});
