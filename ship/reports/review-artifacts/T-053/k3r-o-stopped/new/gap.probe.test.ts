// The real command in a real terminal (tmux, socket k3ro): what is typed ahead after fg, a code in a changed window, a stop
// while something is written.
import { execFileSync } from "node:child_process";
import { newOpaqueId } from "@yaarian/shared";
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


// tmux run-shell-free: the word is sent `gap` ms after fg. Each gap twice.
for (const gap of [0, 0, 20, 20, 60, 60, 150, 150, 400]) it(`T5 the word ${gap} ms after fg, window 100 to 60`, async () => {
  const person = await k.people.person();
  await start();
  await lose(person.handle);
  key("C-z"); await until("Stopped"); await resize(60);
  key("fg", "Enter"); const at = Date.now(); await delay(gap); key("close", "Enter");
  const sent = Date.now() - at;
  await delay(700);
  say("T5", `gap ${gap}, sent after ${sent} ms: ${await k.status(person.accountId)}`);
});
it("T6 fg and the word at once at the question about a bio", async () => {
  const [a, b] = [await k.people.person(), await k.people.person()];
  await k.sql("UPDATE accounts SET bio = 'I like long walks' WHERE id = $1", [b.accountId]);
  await k.sql(`INSERT INTO reports (id, reporter, target, context, category, created_at, retain_until)
    VALUES ($1, $2, $3, 'profile', 'other', now(), now() + interval '30 days')`, [newOpaqueId("rpt"), a.accountId, b.accountId]);
  await start();
  type("1"); await until("Number to open"); type("1"); await until("empty bio"); type("e"); await until("Type empty");
  key("C-z"); await until("Stopped"); await resize(18);
  key("fg", "Enter", "empty", "Enter"); await delay(1_200);
  const bio = (await k.sql("SELECT bio FROM accounts WHERE id = $1", [b.accountId]))[0].bio;
  say("T6", { bio, screen: screen() });
  expect(bio).not.toBe("");
});
