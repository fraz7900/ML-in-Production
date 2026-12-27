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

it.each(["plain","linked","term"])("interrupt while writing invitation %s",async mode=>{
 const p=await k.people.person()
 await start(160,30)
 if(mode==="linked") await lose(p.handle)
 else {type("3");await until("account before");type("n");await until("Type new")}
 const db=await k.suite.pool.connect()
 const count=async()=>Number((await k.sql("SELECT count(*) n FROM invitations"))[0].n)
 const before=await count()
 try{
  await db.query("BEGIN")
  await db.query("LOCK TABLE invitations IN SHARE MODE")
  type(mode==="linked"?"close":"new")
  await expect.poll(async()=>Number((await db.query("SELECT count(*) n FROM pg_locks WHERE NOT granted AND relation='invitations'::regclass AND database=(SELECT oid FROM pg_database WHERE datname=current_database())")).rows[0].n)).toBeGreaterThan(0)
  if(mode==="term"){const pid=command();expect(pid).toBeGreaterThan(1);process.kill(pid,"SIGTERM")}else key("C-c")
  await delay(160)
  await db.query("COMMIT")
  await until(mode==="term"?"code 1":"code 130")
  const end=left().join(" "),made=await count()-before
  say("interrupt",{mode,end,made,status:await k.status(p.accountId)})
  expect(made).toBe(0)
 }finally{await db.query("ROLLBACK");db.release()}
})
it("resize narrow then fg then widen at close",async()=>{
 const p=await k.people.person()
 await start(100,30);await lose(p.handle)
 key("C-z");await delay(850)
 tmux("resize-window","-t","t","-x","18");await delay(300)
 type("fg");await delay(850)
 const narrow=shown()
 tmux("resize-window","-t","t","-x","90");await delay(300)
 const wide=shown()
 type("close");await delay(750)
 say("resize",{narrow,wide,status:await k.status(p.accountId)})
 expect(await k.status(p.accountId)).toBe("active")
})
it("resize to 24 before fg at bio",async()=>{
 const a=await k.people.person(),b=await k.people.person()
 await k.sql("UPDATE accounts SET bio=$2 WHERE id=$1",[b.accountId,"abcdefghijklmnopqrstuvDone."])
 await k.sql("INSERT INTO reports(id,reporter,target,context,category,created_at,retain_until) VALUES($1,$2,$3,'profile','other',now(),now()+interval '30 days')",[newOpaqueId("rpt"),a.accountId,b.accountId])
 await start(100,50);type("1");await until("Number to open");type("1");await until("e empty");type("e");await until("Type empty")
 key("C-z");await delay(850);tmux("resize-window","-t","t","-x","24");await delay(300);type("fg");await delay(950)
 const back=shown();say("24 fg",{back});expect(back.split("\n")).not.toContain("Done.")
})
