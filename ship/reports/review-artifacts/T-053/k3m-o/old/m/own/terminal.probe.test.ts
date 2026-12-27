// The real command in a real terminal (tmux, a socket of its own), at this head's words.
import { execFileSync } from "node:child_process";

import { newOpaqueId } from "@yaarian/shared";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";

import { delay, kit, say, type Kit } from "../s/kit.js";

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

const resume=async(width:number)=>{
 key("C-z");await until("Stopped")
 tmux("resize-window","-t","t","-x",String(width))
 type("fg")
 await delay(400)
}
it("plain main, code survives resumes once, clears, menu with notice refreshes",async()=>{
 await start(115,50)
 for(const w of [115,92]){await resume(w);expect(shown()).toContain("1 open reports")}
 type("3");await until("account before");type("no");await until("Type new");type("new")
 const c=(await until(CODE)).match(CODE)![0].replaceAll(" ","")
 const count=()=>all().replace(/\s+/g,"").split(c).length-1
 expect(count()).toBe(1)
 for(const w of [92,120,18,115]){await resume(w);expect(count()).toBe(1)}
 key("Enter");await until("A code was made.")
 expect(count()).toBe(0)
 await resume(115);expect(shown()).toContain("Press Enter to read the page again.")
 key("Enter");await until("A code was made.")
 expect(count()).toBe(0)
 expect((await k.lines()).filter(x=>x.action==="invite")).toHaveLength(1)
})
it.each([[120,"clo","se"],[120,"","close"],[86,"clo","close"],[86,"","close"]])("pending close width %s prefix '%s' rest %s",async(w,prefix,rest)=>{
 const p=await k.people.person()
 await start(120,40)
 type("4");await until("Type the exact handle");type(p.handle);await until("Type close")
 if(prefix)key("-l",prefix)
 await resume(w)
 expect(shown()).toContain("Press Enter to read the page again.")
 expect(shown()).not.toContain(p.handle)
 type(rest);await until("Nothing was done.")
 expect((await k.row(p.accountId)).status).toBe("active")
})
it("main menu width corrected after refusal",async()=>{
 await start(18,50)
 type("3");await until("Window is too")
 tmux("resize-window","-t","t","-x","120");await delay(300)
 key("Enter");await delay(400)
 say("width",shown().trim())
 expect(shown()).not.toContain("Window is too narrow")
})

