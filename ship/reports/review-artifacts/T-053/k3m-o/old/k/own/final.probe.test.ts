// The real command in a real terminal (tmux, a socket of its own), at this head's words.
import { execFileSync } from "node:child_process";

import { newOpaqueId } from "@yaarian/shared";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";

import { delay, kit, say, type Kit } from "../c2/kit.js";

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
const lose = async (handle: string) => {
  type("4"); await until("Type the exact handle");
  type(handle); await until("Type close to do it");
};
const plain = async () => { type("3"); await until("account before"); type("no"); await until("Type new"); };
const command = () => Number(execFileSync("ps", ["--ppid", tmux("display", "-p", "-t", "t", "#{pane_pid}").trim(), "-o", "pid="],
  { encoding: "utf8" }).trim().split("\n")[0]);
const codes = async (id: string | null) => (await k.sql(id === null
  ? "SELECT count(*)::int AS n FROM invitations WHERE after_account_id IS NULL"
  : "SELECT count(*)::int AS n FROM invitations WHERE after_account_id = $1", id === null ? [] : [id]))[0].n as number;
const waits = async () => {
  for (let i = 0; i < 80; i++) {
    if ((await k.sql("SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND application_name = 'yaarian_staff' AND wait_event_type = 'Lock'")).length) return;
    await delay(50);
  }
  throw new Error(`nothing waits\n${shown()}`);
};
// Holds a lock while `during` runs; released after it.
async function held(sql: string, values: unknown[], during: () => Promise<void>) {
  const db = await k.suite.pool.connect();
  try {
    await db.query("BEGIN");
    await db.query(sql, values);
    await during();
    await db.query("COMMIT");
  } finally {
    await db.query("ROLLBACK").catch(() => undefined);
    db.release();
  }
}
const KEY = "SELECT pg_advisory_xact_lock(0, (SELECT lock_seq FROM accounts WHERE id = $1)::int)";
const cut = { "Ctrl-C": () => key("C-c"), SIGTERM: () => process.kill(command(), "SIGTERM") };
const code = { "Ctrl-C": "code 130", SIGTERM: "code 1" };



import {decisionsOn} from "@src/staff/decisions.js"
it("695 already closed then Ctrl-C",async()=>{
 const a=await k.people.person()
 await start(150,40);await lose(a.handle)
 expect((await decisionsOn(k.command,"s2").closeAccount(a.accountId)).answer).toBe("done")
 type("close")
 await until("A colleague has closed")
 const before=shown()
 expect(before).toContain("type code.")
 key("C-c");await until("code 130")
 say("695",{before,end:left()})
 expect(left().join(" ")).toContain("type code.")
})
