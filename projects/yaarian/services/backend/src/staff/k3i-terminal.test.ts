// T-053 K3i (676): real command in a real pseudo-terminal via `script` (no tmux, no fixed socket or name).
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { newOpaqueId } from "@yaarian/shared";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { isolatedDatabase, skipDbTests } from "../test-db.js";

const BACKEND = new URL("../../", import.meta.url).pathname;
const CLOSED_NO_CODE = "The old account is closed. No code was made. Make one from Somebody lost their phone with the same handle.";
const CODE = /\b[0-9A-Z]{4} [0-9A-Z]{4} [0-9A-Z]{4} [0-9A-Z]{4}\b/;
const lastScreen = (out: string) => {
  const parts = out.split("\x1b[H");
  return parts.at(-1) ?? out;
};

describe.skipIf(skipDbTests)("T-053 K3i 676: real command via script", { timeout: 90_000 }, () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let made = 0;
  let active: ChildProcess | undefined;
  let exited: Promise<number | null> | undefined;

  beforeAll(async () => { db = await isolatedDatabase(); }, 40_000);
  afterAll(async () => { await db?.close(); });
  afterEach(async () => {
    if (active && active.exitCode === null && active.pid !== undefined) {
      try { process.kill(active.pid, "SIGKILL"); } catch { /* already gone */ }
    }
    if (exited) await exited;
    active = undefined;
    exited = undefined;
    await db.pool.query(`ALTER TABLE staff_log DISABLE TRIGGER USER; TRUNCATE accounts, invitations, staff_log CASCADE;
      ALTER TABLE staff_log ENABLE ALWAYS TRIGGER staff_log_stamp;
      ALTER TABLE staff_log ENABLE ALWAYS TRIGGER staff_log_no_change`);
  });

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

  function findNodeChild(parentPid: number): number {
    for (let i = 0; i < 40; i++) {
      try {
        const out = execFileSync("ps", ["--ppid", String(parentPid), "-o", "pid="], { encoding: "utf8" }).trim();
        const pid = Number(out.split("\n")[0]?.trim());
        if (pid > 0) return pid;
      } catch { /* child may not be listed yet */ }
    }
    throw new Error(`no child pid for script ${parentPid}`);
  }

  async function start() {
    let output = "";
    const proc = spawn("script", ["-qefc", "exec node --import tsx src/staff/main.ts", "/dev/null"], {
      cwd: BACKEND,
      stdio: ["pipe", "pipe", "pipe"],
      env: {
        PATH: process.env.PATH,
        TERM: "xterm-256color",
        DEPLOY_ENV: "test",
        DATABASE_URL: db.config.DATABASE_URL,
        INVITATION_REQUIRED: "true",
        STAFF_NAME: "s1",
      },
    });
    active = proc;
    exited = new Promise<number | null>((resolve) => { proc.once("exit", (code) => resolve(code)); });
    proc.stdout.on("data", (chunk: Buffer) => { output += chunk.toString("utf8"); });
    proc.stderr.on("data", (chunk: Buffer) => { output += chunk.toString("utf8"); });
    const until = async (what: string | RegExp) => {
      for (let i = 0; i < 120; i++) {
        const screen = lastScreen(output);
        if (typeof what === "string" ? screen.includes(what) : what.test(screen)) return screen;
        await delay(100);
      }
      throw new Error(`never shown: ${what}\n${output}`);
    };
    const type = (words: string) => { proc.stdin.write(`${words}\r`); };
    await until("1 open reports");
    return {
      proc,
      until,
      type,
      raw: (bytes: string) => { proc.stdin.write(bytes); },
      output: () => output,
      exitCode: () => exited!,
    };
  }

  async function openLostPhone(s: Awaited<ReturnType<typeof start>>, handle: string) {
    s.type("4");
    await s.until("Type the exact handle");
    s.type(handle);
    await s.until("Type close to do it");
  }

  async function whileClosingWait(kind: "ctrl-c" | "sigterm") {
    const person = await account();
    const s = await start();
    await openLostPhone(s, person.handle);
    const holder = await db.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT pg_advisory_xact_lock(0, (SELECT lock_seq FROM accounts WHERE id = $1)::int)", [person.id]);
      s.type("close");
      let waited = false;
      for (let i = 0; i < 60; i++) {
        const w = await db.pool.query(
          "SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'",
        );
        if (w.rows.length > 0) { waited = true; break; }
        await delay(50);
      }
      expect(waited).toBe(true);
      if (kind === "ctrl-c") s.raw("\x03");
      else process.kill(findNodeChild(s.proc.pid!), "SIGTERM");
      await delay(200);
      await holder.query("COMMIT");
      const code = await s.exitCode();
      expect(code).toBe(kind === "ctrl-c" ? 130 : 1);
      expect(await statusOf(person.id)).toBe("closed");
      expect(await codeCount(person.id)).toBe(0);
      expect(lastScreen(s.output())).toContain(CLOSED_NO_CODE);
    } finally {
      await holder.query("ROLLBACK").catch(() => undefined);
      holder.release();
    }
  }

  it("(a) Ctrl-C (\\x03 raw byte) while closing waits for lock: closed, no code, exact last line", () => whileClosingWait("ctrl-c"));
  it("(b) SIGTERM to node child while closing waits for lock: closed, no code, exact last line", () => whileClosingWait("sigterm"));

  it("(c) closing done, invite fails (busy), then Ctrl-C at menu: exact last line", async () => {
    const person = await account();
    const s = await start();
    await openLostPhone(s, person.handle);
    const holder = await db.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("LOCK TABLE invitations IN ACCESS EXCLUSIVE MODE");
      s.type("close");
      await s.until("The old account is closed. No code could be made now.");
      s.raw("\x03");
      expect(await s.exitCode()).toBe(130);
      await holder.query("ROLLBACK");
      expect(await statusOf(person.id)).toBe("closed");
      expect(await codeCount(person.id)).toBe(0);
      expect(lastScreen(s.output())).toContain(CLOSED_NO_CODE);
    } finally {
      await holder.query("ROLLBACK").catch(() => undefined);
      holder.release();
    }
  });

  it("(d) close, code shown on screen, then Ctrl-C: last line says done", async () => {
    const person = await account();
    const s = await start();
    await openLostPhone(s, person.handle);
    s.type("close");
    await s.until(CODE);
    s.raw("\x03");
    expect(await s.exitCode()).toBe(130);
    expect(await statusOf(person.id)).toBe("closed");
    expect(await codeCount(person.id)).toBe(1);
    expect(lastScreen(s.output())).toContain("The last decision was done.");
  });
});
