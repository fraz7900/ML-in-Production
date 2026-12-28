import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

import { buildApp } from "../app.js";
import { readConfig } from "../config.js";
import { idleMedia } from "../pair-lock-harness.js";
import { callPeople } from "../test-call-ends.js";
import { skipDbTests } from "../test-db.js";
import { decisionsOn } from "./decisions.js";
import { readFixtures } from "./test-read-fixtures.js";

const backend = new URL("../../", import.meta.url).pathname;
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const CODE = /\b[0-9A-Z]{4} [0-9A-Z]{4} [0-9A-Z]{4} [0-9A-Z]{4}\b/;

describe.skipIf(skipDbTests)("staff command K3m terminal rules", { timeout: 45_000 }, () => {
  const t = readFixtures();
  const appFor = (required: boolean) => buildApp({
    config: readConfig({ ...process.env, DATABASE_URL: t.url, INVITATION_REQUIRED: String(required) }),
    pool: t.pool, redisPrefix: randomUUID(), media: idleMedia,
  });

  function makeTmux() {
    const socket = `k3m_tty_${process.pid}_${randomUUID().slice(0, 8)}`;
    const tmux = (...args: string[]) => execFileSync("tmux", ["-L", socket, "-f", "/dev/null", ...args], { encoding: "utf8" });
    const pane = () => tmux("capture-pane", "-p", "-t", "t");
    const all = () => tmux("capture-pane", "-p", "-S", "-", "-E", "-", "-t", "t");
    const send = (...args: string[]) => tmux("send-keys", "-t", "t", ...args);
    const type = (line: string) => { send("-l", line); send("Enter"); };
    const start = async (columns = 100, rows = 40) => {
      tmux("new-session", "-d", "-s", "t", "-x", String(columns), "-y", String(rows), "-c", backend, "env", "-i",
        `PATH=${process.env.PATH}`, "TERM=tmux-256color", "DEPLOY_ENV=test", `DATABASE_URL=${t.url}`,
        "INVITATION_REQUIRED=true", "STAFF_NAME=s1", "PS1=K3M$ ", "bash", "--norc", "--noprofile");
      await expect.poll(pane, { timeout: 5_000 }).toContain("K3M$");
      type("node --import tsx src/staff/main.ts; echo staff-exit=$?");
      await expect.poll(pane, { timeout: 10_000 }).toContain("1 open reports");
    };
    const kill = () => { try { tmux("kill-server"); } catch { /* already gone */ } };
    return { tmux, pane, all, send, type, start, kill };
  }

  it("752/392: same-width fg on an open report does not redraw stale active status or bio", async () => {
    const app = appFor(false);
    const tty = makeTmux();
    try {
      const people = callPeople(app, t.pool);
      const a = await people.person();
      const b = await people.person();
      await t.sql("UPDATE accounts SET bio = 'CurrentOnlyMarker' WHERE id = $1", [b.accountId]);
      await t.report({ id: a.accountId, handle: a.handle }, { id: b.accountId, handle: b.handle });
      await tty.start(100, 40);
      tty.type("1");
      await expect.poll(tty.pane, { timeout: 5_000 }).toContain("Number to open");
      tty.type("1");
      await expect.poll(tty.pane, { timeout: 5_000 }).toContain("CurrentOnlyMarker");
      tty.send("C-z");
      await expect.poll(tty.pane, { timeout: 5_000 }).toContain("Stopped");
      expect((await people.send("DELETE", "/v1/account", b)).statusCode).toBe(200);
      tty.type("fg");
      await expect.poll(tty.pane, { timeout: 5_000 }).toContain("Press Enter to read the page again.");
      expect(tty.pane()).not.toContain("CurrentOnlyMarker");
      expect(tty.pane()).not.toContain("Now: active");
      tty.send("Enter");
      await expect.poll(tty.pane, { timeout: 5_000 }).toContain("Now: closed");
      expect(tty.pane()).not.toContain("CurrentOnlyMarker");
      expect((await t.lines()).filter((line) => line.action === "open_report")).toHaveLength(1);
    } finally {
      tty.kill();
      await app.close();
    }
  });

  it("752/392: same-width fg at empty confirmation suppresses old bio and rejects confirmed word", async () => {
    const app = appFor(false);
    const tty = makeTmux();
    try {
      const people = callPeople(app, t.pool);
      const a = await people.person();
      const b = await people.person();
      await t.sql("UPDATE accounts SET bio = 'ConfirmBioMarker' WHERE id = $1", [b.accountId]);
      await t.report({ id: a.accountId, handle: a.handle }, { id: b.accountId, handle: b.handle });
      await tty.start(100, 40);
      tty.type("1");
      await expect.poll(tty.pane, { timeout: 5_000 }).toContain("Number to open");
      tty.type("1");
      await expect.poll(tty.pane, { timeout: 5_000 }).toContain("e empty bio");
      tty.type("e");
      await expect.poll(tty.pane, { timeout: 5_000 }).toContain("Type empty to do it");
      tty.send("C-z");
      await expect.poll(tty.pane, { timeout: 5_000 }).toContain("Stopped");
      tty.type("fg");
      await expect.poll(tty.pane, { timeout: 5_000 }).toContain("Press Enter to read the page again.");
      expect(tty.pane()).not.toContain("ConfirmBioMarker");
      tty.type("empty");
      await expect.poll(tty.pane, { timeout: 5_000 }).toContain("Nothing was done.");
      expect((await t.lines()).map((line) => line.action)).not.toContain("empty_bio");
    } finally {
      tty.kill();
      await app.close();
    }
  });

  it("752: code page replays after fg at the same width and at a different width, then clears after Enter", async () => {
    const tty = makeTmux();
    try {
      await tty.start(100, 40);
      tty.type("3");
      await expect.poll(tty.pane, { timeout: 5_000 }).toContain("account before");
      tty.type("no");
      await expect.poll(tty.pane, { timeout: 5_000 }).toContain("Type new");
      tty.type("new");
      await expect.poll(tty.pane, { timeout: 5_000 }).toContain("Invitation code (valid 14 days):");
      const code = tty.pane().match(CODE)?.[0];
      expect(code).toBeDefined();
      tty.send("C-z");
      await expect.poll(tty.pane, { timeout: 5_000 }).toContain("Stopped");
      tty.type("fg");
      await delay(300);
      expect(tty.pane()).toContain(code!);
      tty.send("C-z");
      await expect.poll(tty.pane, { timeout: 5_000 }).toContain("Stopped");
      tty.tmux("resize-window", "-t", "t", "-x", "120");
      tty.type("fg");
      await delay(300);
      expect(tty.pane()).toContain(code!);
      tty.send("Enter");
      await expect.poll(tty.pane, { timeout: 5_000 }).toContain("A code was made.");
      expect(tty.pane()).not.toContain(code!);
    } finally {
      tty.kill();
    }
  });

  it("750/751: Ctrl-C final line never promises type code after colleague close or reading another report", async () => {
    const tty = makeTmux();
    try {
      const a = await t.account();
      const b = await t.account();
      const c = await t.account();
      await t.report(b, c);
      await tty.start(150, 40);
      tty.type("4");
      await expect.poll(tty.pane, { timeout: 5_000 }).toContain("Type the exact handle");
      tty.type(a.handle);
      await expect.poll(tty.pane, { timeout: 5_000 }).toContain("Type close to do it");
      expect((await decisionsOn(t.pool, "s2").closeAccount(a.id)).answer).toBe("done");
      tty.type("close");
      await expect.poll(tty.pane, { timeout: 5_000 }).toContain("A colleague has closed");
      tty.type("1");
      await expect.poll(tty.pane, { timeout: 5_000 }).toContain("Number to open");
      tty.type("1");
      await expect.poll(tty.pane, { timeout: 5_000 }).toContain("b back");
      tty.send("C-c");
      await expect.poll(tty.pane, { timeout: 5_000 }).toContain("staff-exit=130");
      const end = tty.all().split("\n").filter(Boolean).join(" ");
      expect(end).not.toContain("type code.");
      expect(end).toContain("Look the handle up again in Somebody lost their phone.");
    } finally {
      tty.kill();
    }
  });
});
