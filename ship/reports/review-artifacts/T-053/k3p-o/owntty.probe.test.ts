// The real command in a real terminal: Ctrl-Z and fg ON each confirmation page that carries a notice, half a word typed before,
// a narrowed window during it, Ctrl-C there.
import { execFileSync } from "node:child_process";

import { afterAll, afterEach, beforeAll, expect, it } from "vitest";

import { delay, kit, say, type Kit } from "./s/kit.js";

const BACKEND = new URL("../../projects/yaarian/services/backend", import.meta.url).pathname;
const socket = `k3po_own_${process.pid}`;
const tmux = (...args: string[]) => execFileSync("tmux", ["-L", socket, "-f", "/dev/null", ...args], { encoding: "utf8" });
const MADE = "A code was made.";
let k: Kit;
beforeAll(async () => { k = await kit(); });
afterAll(async () => { await k?.close(); });
afterEach(async () => { try { tmux("kill-server"); } catch { /* it is gone */ } await delay(250); });

const shown = () => tmux("capture-pane", "-J", "-p", "-S", "-", "-E", "-", "-t", "t");
const key = (...keys: string[]) => tmux("send-keys", "-t", "t", ...keys);
const type = (words: string) => { tmux("send-keys", "-t", "t", "-l", words); key("Enter"); };
const count = (text: string, one: string) => text.split(one).length - 1;
async function until(what: string) {
  for (let i = 0; i < 150; i++) {
    const screen = shown();
    if (screen.includes(what)) return screen;
    await delay(100);
  }
  throw new Error(`never shown: ${what}\n${shown()}`);
}
async function start(me: string) {
  tmux("new-session", "-d", "-s", "t", "-x", "160", "-y", "40", "-c", BACKEND, "env", "-i", `TMPDIR=${process.env.TMPDIR}`,
    "TSX_DISABLE_CACHE=1", `STAFF_ACCOUNT=${me}`, `PATH=${process.env.PATH}`, "PS1=shell$ ", "TERM=tmux-256color", "DEPLOY_ENV=test",
    `DATABASE_URL=${k.suite.config.DATABASE_URL}`, "STAFF_NAME=s1", "INVITATION_REQUIRED=true", "bash", "--norc", "--noprofile");
  await until("shell$");
  type("node --import tsx src/staff/main.ts");
  await until("1 open reports");
  type("3"); await until("account before");
  type("no"); await until("Type new");
  type("new"); await until("Press Enter when you have written");
  key("Enter"); await until(MADE);
}
async function awayAndBack() {
  key("C-z"); await until("Stopped");
  type("fg"); return until("Press Enter to read the page again.");
}

it("Ctrl-Z on the pages: the notice once, a half word is dropped, nothing is decided", async () => {
  const [me, a] = [await k.people.person(), await k.people.person()];
  await start(me.accountId);
  const seen: Record<string, number> = {};
  type("3"); await until("account before");
  type("no"); seen["new page"] = count(await until("Type new"), MADE);
  tmux("send-keys", "-t", "t", "-l", "ne");
  seen["new page after fg"] = count(await awayAndBack(), MADE);
  type("new"); seen["menu after the new page"] = count(await until("Nothing was done."), MADE);
  type("4"); await until("exact handle");
  type(a.handle); seen["close page"] = count(await until("Type close"), MADE);
  tmux("send-keys", "-t", "t", "-l", "clo");
  await awayAndBack();
  type("close"); seen["menu after the close page"] = count(await until("Nothing was done."), MADE);
  type("q"); await until("shell$");
  say("tty own", seen);
  expect((await k.row(a.accountId)).status).toBe("active");
  expect((await k.lines()).filter((line) => line.action === "invite")).toHaveLength(1);
  expect((await k.lines()).filter((line) => line.action === "close_account")).toHaveLength(0);
  expect(seen).toEqual({ "new page": 1, "new page after fg": 0, "menu after the new page": 1, "close page": 1, "menu after the close page": 0 });
});

it("narrowed on the close page, then Ctrl-C at the page after widening: no decision, no false last line", async () => {
  const [me, a] = [await k.people.person(), await k.people.person()];
  await start(me.accountId);
  type("4"); await until("exact handle");
  type(a.handle); await until("Type close");
  tmux("resize-window", "-t", "t", "-x", "19");
  await delay(300);
  type("close"); await delay(600);
  tmux("resize-window", "-t", "t", "-x", "160");
  await delay(300);
  const narrow = shown();
  key("Enter"); await until("q leave");
  type("4"); await until("exact handle");
  type(a.handle); await until("Type close");
  key("C-c");
  await until("shell$");
  const end = shown();
  say("tty narrow", { narrow, end });
  expect((await k.row(a.accountId)).status).toBe("active");
  expect(end).not.toMatch(/The last decision was done|is closed\./);
});
