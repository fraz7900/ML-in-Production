// The real command in a real terminal (tmux, a socket of its own): what stays on the screen and in the scrollback, Ctrl-C,
// Ctrl-Z, a closed terminal, typing ahead, a narrow window, and what the command says about the last decision.
import { execFileSync } from "node:child_process";

import { newOpaqueId } from "@yaarian/shared";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";

import { delay, kit, say, type Kit } from "./kit.js";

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
    "INVITATION_REQUIRED=true", "STAFF_NAME=s1", "bash", "--norc", "--noprofile");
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

it("18 columns while stopped at new lost-phone prompt",async()=>{
 const p=await k.people.person()
 const name="abcdefghijklmnopDone"
 await k.sql("UPDATE accounts SET handle=$1 WHERE id=$2",[name,p.accountId])
 await start(100,48);await lose(name)
 key("C-z");await until("shell$")
 tmux("resize-window","-t","t","-x","18");await delay(350)
 type("fg");await delay(1200)
 const back=shown()
 type("close");await delay(900)
 const status=await k.status(p.accountId)
 say("18 fg",{back,status})
 expect(status).toBe("active")
 expect(back).not.toContain("abcdefghijklmnop")
})
it("closed terminal during invitation write",async()=>{
 await start(160,30)
 type("3");await until("account before");type("n");await until("Type new")
 const db=await k.suite.pool.connect()
 const count=async()=>Number((await k.sql("SELECT count(*) n FROM invitations"))[0].n)
 const before=await count()
 try{
  await db.query("BEGIN")
  await db.query("LOCK TABLE invitations IN SHARE MODE")
  type("new")
  await expect.poll(async()=>Number((await db.query("SELECT count(*) n FROM pg_locks WHERE NOT granted AND relation='invitations'::regclass AND database=(SELECT oid FROM pg_database WHERE datname=current_database())")).rows[0].n)).toBeGreaterThan(0)
  tmux("kill-server");await delay(220)
  await db.query("COMMIT");await delay(1200)
  const made=await count()-before
  say("closed tty during insert",{made})
  expect(made).toBe(0)
 }finally{await db.query("ROLLBACK");db.release()}
})
