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

it.each(["delete","reflow"])("resume report after %s",async mode=>{
 await k.empty()
 const a=await k.people.person(),b=await k.people.person()
 const put=async bio=>expect((await k.people.send("PUT","/v1/me/profile",b,{languages:["en"],interests:["music"],bio})).statusCode).toBe(200)
 await put("Report copy")
 await k.report(a,b)
 await put("abcdefghijklmnopqrstuvDone.")
 await start(100,90)
 type("1");await until("Number to open")
 type("1");await until("e empty bio")
 expect(shown()).toContain("Report copy")
 expect(shown()).toContain("abcdefghijklmnopqrstuvDone.")
 if(mode==="reflow"){
 tmux("resize-window","-t","t","-x","24");await delay(250)
 type("z");await delay(250)
 }
 key("C-z");await until("Stopped")
 if(mode==="delete"){
 await k.remove(b)
 tmux("resize-window","-t","t","-x","80")
 }
 type("fg");await delay(600)
 if(mode==="delete"){
 await until("Press Enter to go back")
 expect(shown()).not.toContain("abcdefghijklmnopqrstuvDone.")
 key("Enter");await delay(400)
 const screen=shown()
 say("after delete",{screen})
 expect(screen).not.toContain("abcdefghijklmnopqrstuvDone.")
 }else{
 const screen=shown();say("reflow",{screen});expect(screen.split("\n")).not.toContain("Done.")
 }
})
