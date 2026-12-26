// T-053 K3i (676): real command in a real tmux terminal in raw mode (Ctrl-C as \x03 byte, SIGTERM, invite failure, code screen).
import { execFileSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { newOpaqueId } from "@yaarian/shared";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { isolatedDatabase, skipDbTests } from "../test-db.js";

const SOCKET = "yaarian_k3i_term";
const BACKEND = new URL("../../", import.meta.url).pathname;
const CLOSED_NO_CODE = "The old account is closed. No code was made. Make one from Somebody lost their phone with the same handle.";
const CODE = /\b[0-9A-Z]{4} [0-9A-Z]{4} [0-9A-Z]{4} [0-9A-Z]{4}\b/;
const tmux = (...args: string[]) => execFileSync("tmux", ["-L", SOCKET, "-f", "/dev/null", ...args], { encoding: "utf8" });

describe.skipIf(skipDbTests)("T-053 K3i 676: real command in tmux", { timeout: 90_000 }, () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let made = 0;
  beforeAll(async () => { db = await isolatedDatabase(); }, 40_000);
  afterAll(async () => { await db?.close(); });
  afterEach(async () => {
    try { tmux("kill-server"); } catch { /* already gone */ }
    await db.pool.query(`ALTER TABLE staff_log DISABLE TRIGGER USER; TRUNCATE accounts, invitations, staff_log CASCADE;
      ALTER TABLE staff_log ENABLE ALWAYS TRIGGER staff_log_stamp;
      ALTER TABLE staff_log ENABLE ALWAYS TRIGGER staff_log_no_change`);
  });

  const shown = () => tmux("capture-pane", "-p", "-t", "t");
  const all = () => tmux("capture-pane", "-p", "-S", "-", "-E", "-", "-t", "t");
  const key = (...keys: string[]) => tmux("send-keys", "-t", "t", ...keys);
  const type = (words: string) => { tmux("send-keys", "-t", "t", "-l", words); key("Enter"); };
  async function until(what: string | RegExp) {
    for (let i = 0; i < 120; i++) {
      const screen = shown();
      if (typeof what === "string" ? screen.includes(what) : what.test(screen)) return screen;
      await delay(100);
    }
    throw new Error(`never shown: ${what}\n${all()}`);
  }
  async function account() {
    const id = newOpaqueId("acct");
    const handle = `k3i_${++made}_${id.slice(-5)}`;
    await db.pool.query(
      "INSERT INTO accounts (id, handle, terms_version, declared_adult, interests) VALUES ($1, $2, '2026-12-16', true, '{music}')",
      [id, handle],
    );
    return { id, handle };
  }
  const statusOf = async (id: string) => (await db.pool.query("SELECT status FROM accounts WHERE id = $1", [id])).rows[0]?.status;
  const codeCount = async (id: string) =>
    (await db.pool.query("SELECT count(*)::int AS n FROM invitations WHERE after_account_id = $1", [id])).rows[0].n as number;
  const commandPid = () => Number(execFileSync("ps", ["--ppid", tmux("display", "-p", "-t", "t", "#{pane_pid}").trim(), "-o", "pid="],
    { encoding: "utf8" }).trim().split("\n")[0]);

  async function start() {
    tmux("new-session", "-d", "-s", "t", "-x", "110", "-y", "30", "-c", BACKEND, "env", "-i",
      `PATH=${process.env.PATH}`, "PS1=shell$ ", "TERM=tmux-256color", "DEPLOY_ENV=test",
      `DATABASE_URL=${db.config.DATABASE_URL}`, "INVITATION_REQUIRED=true", "STAFF_NAME=s1",
      "bash", "--norc", "--noprofile");
    await until("shell$");
    type("node --import tsx src/staff/main.ts; echo code $?");
    await until("1 open reports");
  }
  async function openLostPhone(handle: string) {
    type("4"); await until("Type the exact handle");
    type(handle); await until("Type close to do it");
  }

  async function whileClosingWait(signal: "C-c" | "SIGTERM") {
    const person = await account();
    await start();
    await openLostPhone(person.handle);
    const holder = await db.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT pg_advisory_xact_lock(0, (SELECT lock_seq FROM accounts WHERE id = $1)::int)", [person.id]);
      type("close");
      let waited = false;
      for (let i = 0; i < 60; i++) {
        const w = await db.pool.query(
          "SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'",
        );
        if (w.rows.length > 0) { waited = true; break; }
        await delay(50);
      }
      expect(waited).toBe(true);
      if (signal === "C-c") key("C-c");
      else process.kill(commandPid(), "SIGTERM");
      await delay(200);
      await holder.query("COMMIT");
      await until(signal === "C-c" ? "code 130" : "code 1");
      expect(await statusOf(person.id)).toBe("closed");
      expect(await codeCount(person.id)).toBe(0);
      expect(all()).toContain(CLOSED_NO_CODE);
    } finally {
      await holder.query("ROLLBACK").catch(() => undefined);
      holder.release();
    }
  }

  it("(a) Ctrl-C (\\x03 raw byte) while closing waits for lock: closed, no code, exact last line", () => whileClosingWait("C-c"));
  it("(b) SIGTERM while closing waits for lock: closed, no code, exact last line", () => whileClosingWait("SIGTERM"));

  it("(c) closing done, invite fails (busy), then Ctrl-C at menu: exact last line", async () => {
    const person = await account();
    await start();
    await openLostPhone(person.handle);
    const holder = await db.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("LOCK TABLE invitations IN ACCESS EXCLUSIVE MODE");
      type("close");
      await until("The old account is closed. No code could be made now.");
      key("C-c");
      await until("code 130");
      await holder.query("ROLLBACK");
      expect(await statusOf(person.id)).toBe("closed");
      expect(await codeCount(person.id)).toBe(0);
      expect(all()).toContain(CLOSED_NO_CODE);
    } finally {
      await holder.query("ROLLBACK").catch(() => undefined);
      holder.release();
    }
  });

  it("(d) close, code shown on screen, then Ctrl-C: last line says done", async () => {
    const person = await account();
    await start();
    await openLostPhone(person.handle);
    type("close");
    await until(CODE);
    key("C-c");
    await until("code 130");
    expect(await statusOf(person.id)).toBe("closed");
    expect(await codeCount(person.id)).toBe(1);
    expect(all()).toContain("The last decision was done.");
  });
});
