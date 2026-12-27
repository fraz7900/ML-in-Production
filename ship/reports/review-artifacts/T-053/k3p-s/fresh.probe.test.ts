// Real runMenu and openTerminal, controlled database timing in session.mts.
import { execFileSync } from "node:child_process";

import { newOpaqueId } from "@yaarian/shared";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";

import { delay, kit, say, type Kit } from "./s/kit.js";

const BACKEND = new URL("../../projects/yaarian/services/backend", import.meta.url).pathname;
const socket="t"+process.pid;const tmux = (...args: string[]) => execFileSync("tmux", ["-L", "k3ps_"+socket, "-f", "/dev/null", ...args], { encoding: "utf8" });
let k: Kit;
beforeAll(async () => { k = await kit(); });
afterAll(async () => { await k?.close(); });
afterEach(async () => { try { tmux("kill-server"); } catch { /* it is gone */ } await delay(250); });

const shown = () => tmux("capture-pane", "-J", "-p", "-t", "t");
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
    `TMPDIR=${process.env.TMPDIR}`, "TSX_DISABLE_CACHE=1", `STAFF_ACCOUNT=${me}`, `PATH=${process.env.PATH}`, "PS1=shell$ ", "TERM=tmux-256color", "DEPLOY_ENV=test", `DATABASE_URL=${k.suite.config.DATABASE_URL}`,
    "STAFF_NAME=s1", "INVITATION_REQUIRED=true", "bash", "--norc", "--noprofile");
  await until("shell$");
  type(mode==="main"?"node --import tsx src/staff/main.ts":"node --import tsx ../../../../data/k3p-s/session.mts "+mode);
  await until("1 open reports");
}


let me,mode

const parts=["It is not known whether it was closed.","Look again in a minute.","No code was made.","Look the handle up again in Somebody lost their phone."]
it.each(["head","delta"])("all three after a lost closing %s",async version=>{
 mode=version
 me=(await k.people.person()).accountId
 const a=await k.people.person(), b=await k.people.person()
 await start(180,40)
 type("4");await until("exact handle");type(a.handle);await until("Type close");type("close")
 await until("No code was made.")
 expect((await k.row(a.accountId)).status).toBe("closed")
 const check=(p,expected=1)=>{
 const counts=parts.map(s=>p.split(s).length-1)
 console.log(version,p.split("\n").find(s=>s.includes("to do it"))??"menu",counts)
 expect.soft(counts).toEqual(parts.map(()=>expected))
 }
 for(const word of ["code","close"]){
 for(const resume of [false,true]){
 check(await until("q leave"))
 type("3");await until("account before")
 if(resume){
 key("C-z");await until("Stopped");type("fg");await until("Press Enter to read")
 key("Enter");await until("account before")
 }
 type("no")
 const page=await until("Type new")
 check(page)
 expect(page).toContain("If they had an account before, go back and answer yes.")
 type("back");await until("Nothing was done.")
 }
 check(await until("q leave"))
 type("4");await until("exact handle")
 const target=word==="code"?a:b
 type(target.handle)
 const page=await until("Type "+word+" to do it")
 check(page)
 for(const s of [target.handle,"Account since:","Only go on if you know","Friends and chats do not come back",word==="code"?"Closed:":"Last used on this phone:"])expect(page).toContain(s)
 type("back");check(await until("Nothing was done."),0)
 if(word==="code"){
 const c=await k.people.person()
 type("4");await until("exact handle");type(c.handle);await until("Type close");type("close")
 await until("No code was made.")
 }
 }
 type("q");await until("shell$")
 expect((await k.row(b.accountId)).status).toBe("active")
 expect((await k.lines()).filter(l=>l.action==="invite")).toHaveLength(0)
})
