// The real command in a real terminal (tmux, a socket of its own), at this head's words.
import { execFileSync } from "node:child_process";

import { newOpaqueId } from "@yaarian/shared";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";

import { delay, kit, say, type Kit } from "./s/kit.js";

const BACKEND = new URL("../../projects/yaarian/services/backend", import.meta.url).pathname;
const socket="t"+process.pid;const tmux = (...args: string[]) => execFileSync("tmux", ["-S", "../../../../data/k3n-s/tmp/"+socket, "-f", "/dev/null", ...args], { encoding: "utf8" });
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
    `TMPDIR=${process.env.TMPDIR}`, "TSX_DISABLE_CACHE=1", `STAFF_ACCOUNT=${me}`, `PATH=${process.env.PATH}`, "PS1=shell$ ", "TERM=tmux-256color", "DEPLOY_ENV=test", `DATABASE_URL=${k.suite.config.DATABASE_URL}`,
    "STAFF_NAME=s1", "INVITATION_REQUIRED=true", "bash", "--norc", "--noprofile");
  await until("shell$");
  type("node --import tsx src/staff/main.ts; echo code $?");
  await until("1 open reports");
}


let me
it.each([false,true])("Ctrl-C own %s",async own=>{
 await k.empty()
 const reader=await k.people.person(), other=await k.people.person()
 me=reader.accountId
 const a=(await import("@src/staff/decisions.js")).decisionsOn(k.command,"s2")
 for(const id of [me,other.accountId])expect((await a.ban(id,"rules")).answer).toBe("done")
 const rows=await k.sql("SELECT id FROM accounts WHERE status='banned' ORDER BY lower(handle),id")
 await start(125,45)
 type("2");await until("In force now: 2")
 type(String(1+rows.findIndex(x=>x.id===other.accountId)));await until("Type lift")
 type("lift");say("lift",(await until("Done.")).trim())
 if(own){type("1");say("own",(await until("That is your own account")).trim())}
 key("C-c")
 const final=await until("code 130")
 say("final",final.trim())
 expect(final.includes("The last decision was done.")).toBe(!own)
 expect((await k.row(other.accountId)).status).toBe("active")
})
