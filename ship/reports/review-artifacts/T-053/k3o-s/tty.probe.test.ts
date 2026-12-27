// Real runMenu and openTerminal, controlled database timing in session.mts.
import { execFileSync } from "node:child_process";

import { newOpaqueId } from "@yaarian/shared";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";

import { delay, kit, say, type Kit } from "./s/kit.js";

const BACKEND = new URL("../../projects/yaarian/services/backend", import.meta.url).pathname;
const socket="t"+process.pid;const tmux = (...args: string[]) => execFileSync("tmux", ["-S", "../../../../data/k3o-s/tmp/"+socket, "-f", "/dev/null", ...args], { encoding: "utf8" });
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
  type(mode==="main"?"node --import tsx src/staff/main.ts":"node --import tsx ../../../../data/k3o-s/session.mts "+mode);
  await until("1 open reports");
}


let me,mode
it.each(["head-handle","head-width","head-mid","base-mid","head-yes","base-yes"])("lookup %s",async test=>{
 mode=test
 me=(await k.people.person()).accountId
 const a=await k.people.person()
 await start(200,45)
 type("4");await until("exact handle")
 type(a.handle);await until("Type close")
 type("close");await until("No code was made.")
 expect((await k.row(a.accountId)).status).toBe("closed")
 const counts=s=>["It is not known whether it was closed.","No code was made.","Look the handle up again in Somebody lost their phone."].map(t=>s.split(t).length-1)
 expect(counts(shown())).toEqual([1,1,1])
 const yes=test.endsWith("yes"), mid=test.endsWith("mid"), narrow=test.endsWith("width")
 type(yes?"3":"4");await until(yes?"account before":"exact handle")
 if(mid){type(a.handle);await until("lookup pending")}
 key("C-z");await until("Stopped")
 if(narrow)tmux("resize-window","-t","t","-x","19")
 type("fg")
 if(narrow){
 await until("Window is too")
 key("Enter");await until("q leave")
 expect(counts(shown())).toEqual([1,1,1])
 type("q");await until("shell$")
 return
 }else await until("Press Enter to read")
 if(!mid){
 key("Enter")
 if(yes){await until("account before");type("yes")}
 else {await until("No code was made.");expect(counts(shown())).toEqual([1,1,1]);type("4")}
 await until("exact handle")
 type(a.handle)
 }
 const screen=await until("Type code")
 console.log(mode,counts(screen),screen.trim())
 type("cancel");await until("Nothing was done.")
 expect(counts(shown())).toEqual([0,0,0])
 type("q");await until("shell$")
 expect((await k.lines()).filter(x=>x.action==="invite")).toHaveLength(0)
 expect(counts(screen)).toEqual([1,1,1])
})
it("unmodified main, plain code then 3 Ctrl-Z fg Enter yes",async()=>{
 mode="main"
 me=(await k.people.person()).accountId
 const a=await k.people.person()
 await start(155,40)
 type("3");await until("account before")
 type("no");await until("Type new")
 type("new");await until("Press Enter when you have written")
 key("Enter");await until("A code was made.")
 type("3");await until("account before")
 key("C-z");await until("Stopped")
 type("fg");await until("Press Enter to read")
 key("Enter");await until("account before")
 type("yes");await until("exact handle")
 type(a.handle)
 const p=await until("Type close")
 console.log("main",p.trim())
 type("cancel");await until("Nothing was done.")
 type("q");await until("shell$")
 expect((await k.row(a.accountId)).status).toBe("active")
 expect(p.split("A code was made.")).toHaveLength(2)
})
