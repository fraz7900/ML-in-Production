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

describe.skipIf(skipDbTests)("staff command K3l terminal reproductions", { timeout: 45_000 }, () => {
  const t = readFixtures();
  const appFor = (required: boolean) => buildApp({
    config: readConfig({ ...process.env, DATABASE_URL: t.url, INVITATION_REQUIRED: String(required) }),
    pool: t.pool, redisPrefix: randomUUID(), media: idleMedia,
  });

  function makeTmux() {
    const socket = `k3l_tty_${process.pid}_${randomUUID().slice(0, 8)}`;
    const tmux = (...args: string[]) => execFileSync("tmux", ["-L", socket, "-f", "/dev/null", ...args], { encoding: "utf8" });
    const pane = () => tmux("capture-pane", "-p", "-t", "t");
    const all = () => tmux("capture-pane", "-p", "-S", "-", "-E", "-", "-t", "t");
    const send = (...args: string[]) => tmux("send-keys", "-t", "t", ...args);
    const type = (line: string) => { send("-l", line); send("Enter"); };
    const start = async (columns = 100, rows = 40) => {
      tmux("new-session", "-d", "-s", "t", "-x", String(columns), "-y", String(rows), "-c", backend, "env", "-i",
        `PATH=${process.env.PATH}`, "TERM=tmux-256color", "DEPLOY_ENV=test", `DATABASE_URL=${t.url}`,
        "INVITATION_REQUIRED=true", "STAFF_NAME=s1", "PS1=K3L$ ", "bash", "--norc", "--noprofile");
      await expect.poll(pane, { timeout: 5_000 }).toContain("K3L$");
      type("node --import tsx src/staff/main.ts; echo staff-exit=$?");
      await expect.poll(pane, { timeout: 10_000 }).toContain("1 open reports");
    };
    const kill = () => { try { tmux("kill-server"); } catch { /* already gone */ } };
    return { tmux, pane, all, send, type, start, kill };
  }

  it.each(["delete", "reflow"] as const)("741/390: resume report after %s", async (mode) => {
    const app = appFor(false);
    const tty = makeTmux();
    try {
      const people = callPeople(app, t.pool);
      const a = await people.person();
      const b = await people.person();
      const put = async (bio: string) => {
        const res = await people.send("PUT", "/v1/me/profile", b, { languages: ["en"], interests: ["music"], bio });
        expect(res.statusCode).toBe(200);
      };
      await put("Report copy");
      await t.report({ id: a.accountId, handle: a.handle }, { id: b.accountId, handle: b.handle }, { bio: "Report copy" });
      await put("abcdefghijklmnopqrstuvDone.");
      await tty.start(100, 90);
      tty.type("1");
      await expect.poll(tty.pane, { timeout: 5_000 }).toContain("Number to open");
      tty.type("1");
      await expect.poll(tty.pane, { timeout: 5_000 }).toContain("e empty bio");
      expect(tty.pane()).toContain("Report copy");
      expect(tty.pane()).toContain("abcdefghijklmnopqrstuvDone.");
      if (mode === "reflow") {
        tty.tmux("resize-window", "-t", "t", "-x", "24");
        await delay(250);
        tty.type("z");
        await delay(250);
      }
      tty.send("C-z");
      await expect.poll(tty.pane, { timeout: 5_000 }).toContain("Stopped");
      if (mode === "delete") {
        expect((await people.send("DELETE", "/v1/account", b)).statusCode).toBe(200);
        tty.tmux("resize-window", "-t", "t", "-x", "80");
      }
      tty.type("fg");
      await delay(600);
      await expect.poll(() => tty.pane().replace(/\s+/g, " "), { timeout: 5_000 }).toContain("Press Enter to read the page again.");
      expect(tty.pane()).not.toContain("abcdefghijklmnopqrstuvDone.");
      if (mode === "delete") {
        tty.send("Enter");
        await delay(400);
        expect(tty.pane()).not.toContain("abcdefghijklmnopqrstuvDone.");
        expect(tty.pane()).not.toContain("Now: active");
      } else {
        expect(tty.pane().split("\n")).not.toContain("Done.");
      }
    } finally {
      tty.kill();
      await app.close();
    }
  });

  it("695: Ctrl-C after colleague closed account keeps the code route when nobody new exists", async () => {
    const tty = makeTmux();
    try {
      const a = await t.account();
      await tty.start(150, 40);
      tty.type("4");
      await expect.poll(tty.pane, { timeout: 5_000 }).toContain("Type the exact handle");
      tty.type(a.handle);
      await expect.poll(tty.pane, { timeout: 5_000 }).toContain("Type close to do it");
      expect((await decisionsOn(t.pool, "s2").closeAccount(a.id)).answer).toBe("done");
      tty.type("close");
      await expect.poll(tty.pane, { timeout: 5_000 }).toContain("A colleague has closed");
      expect(tty.pane()).toContain("Look the handle up again in Somebody lost their phone.");
      tty.send("C-c");
      await expect.poll(tty.pane, { timeout: 5_000 }).toContain("staff-exit=130");
      expect(tty.all().split("\n").filter(Boolean).join(" ")).toContain("Look the handle up again in Somebody lost their phone.");
    } finally {
      tty.kill();
    }
  });

  it("695: Ctrl-C after colleague closed account omits code route when a newer account exists", async () => {
    const tty = makeTmux();
    try {
      const line = randomUUID();
      const a = await t.account(line);
      await tty.start(150, 40);
      tty.type("4");
      await expect.poll(tty.pane, { timeout: 5_000 }).toContain("Type the exact handle");
      tty.type(a.handle);
      await expect.poll(tty.pane, { timeout: 5_000 }).toContain("Type close to do it");
      expect((await decisionsOn(t.pool, "s2").closeAccount(a.id)).answer).toBe("done");
      await t.account(line);
      tty.type("close");
      await expect.poll(tty.pane, { timeout: 5_000 }).toContain("A colleague has closed");
      expect(tty.pane()).not.toContain("type code.");
      tty.send("C-c");
      await expect.poll(tty.pane, { timeout: 5_000 }).toContain("staff-exit=130");
      expect(tty.all().split("\n").filter(Boolean).join(" ")).not.toContain("type code.");
    } finally {
      tty.kill();
    }
  });
});
