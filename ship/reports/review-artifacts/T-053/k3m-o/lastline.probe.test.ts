// The real command in a real terminal (tmux, a socket of its own), its database behind a proxy that cuts the COMMIT of the code:
// what stands on the screen, and what the last line says after Ctrl-C.
import { execFileSync } from "node:child_process";

import { afterAll, afterEach, beforeAll, expect, it } from "vitest";

import { delay, kit, say, type Kit } from "./old/m/c2/kit.js";

const BACKEND = new URL("../../projects/yaarian/services/backend", import.meta.url).pathname;
const socket = `yaarian_k3mo_last_${process.pid}`;
const tmux = (...args: string[]) => execFileSync("tmux", ["-L", socket, "-f", "/dev/null", ...args], { encoding: "utf8" });
let k: Kit;
beforeAll(async () => { k = await kit(); });
afterAll(async () => { await k?.close(); });
afterEach(async () => { try { tmux("kill-server"); } catch { /* it is gone */ } await delay(250); });
const shown = () => tmux("capture-pane", "-p", "-t", "t");
const key = (name: string) => tmux("send-keys", "-t", "t", name);
const type = (words: string) => { tmux("send-keys", "-t", "t", "-l", words); key("Enter"); };
async function until(what: string) {
  for (let i = 0; i < 120; i++) {
    if (shown().includes(what)) return;
    await delay(100);
  }
  throw new Error(`never shown: ${what}\n${shown()}`);
}

it.each(["plain", "linked"] as const)("a %s code whose COMMIT got no answer, then Ctrl-C at the menu", async (kind) => {
  const person = await k.people.person();
  if (kind === "linked") {
    const { decisionsOn } = await import("@src/staff/decisions.js");
    expect((await decisionsOn(k.command, "s2").closeAccount(person.accountId)).answer).toBe("done");
  }
  const line = await k.through("drop after", "COMMIT");
  tmux("new-session", "-d", "-s", "t", "-x", "150", "-y", "30", "-c", BACKEND, "env", "-i", `PATH=${process.env.PATH}`,
    "PS1=shell$ ", "TERM=tmux-256color", "DEPLOY_ENV=test", `DATABASE_URL=${line.url}`, "STAFF_NAME=s1",
    "INVITATION_REQUIRED=true", "bash", "--norc", "--noprofile");
  await until("shell$");
  type("node --import tsx src/staff/main.ts; echo code $?");
  await until("1 open reports");
  if (kind === "plain") { type("3"); await until("account before"); type("no"); await until("Type new"); }
  else { type("4"); await until("exact handle"); type(person.handle); await until("Type code"); }
  line.arm();
  type(kind === "plain" ? "new" : "code");
  await until("It is not known whether a code was made");
  const menu = shown().split("\n").filter(Boolean);
  key("C-c");
  await until("code 130");
  say(`last ${kind}`, { menu, end: shown().split("\n").filter(Boolean), codes: (await k.sql("SELECT count(*)::int AS n FROM invitations"))[0].n });
});
