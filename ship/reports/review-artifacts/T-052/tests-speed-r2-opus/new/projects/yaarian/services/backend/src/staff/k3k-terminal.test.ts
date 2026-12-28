import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { describe, expect, it } from "vitest";

import { skipDbTests } from "../test-db.js";
import { readFixtures } from "./test-read-fixtures.js";

const backend = new URL("../../", import.meta.url).pathname;

describe.skipIf(skipDbTests)("711: leaving while the invitation write waits in a real terminal", { timeout: 30_000 }, () => {
  const t = readFixtures();

  it.each([
    ["plain", "Ctrl-C"], ["linked", "Ctrl-C"],
    ["plain", "SIGTERM"], ["linked", "SIGTERM"], ["plain", "terminal closed"],
  ] as const)("%s code, %s", async (kind, departure) => {
    const linked = kind === "linked";
    const person = linked ? await t.account() : undefined;
    const name = `k3k_${randomUUID()}`;
    const url = new URL(t.url);
    url.searchParams.set("application_name", name);
    const tmux = (...args: string[]) => execFileSync("tmux", ["-L", name, "-f", "/dev/null", ...args], { encoding: "utf8" });
    const send = (...args: string[]) => tmux("send-keys", "-t", "t", ...args);
    const type = (line: string) => { send("-l", line); send("Enter"); };
    const pane = () => tmux("capture-pane", "-p", "-t", "t");
    const waitFor = async (text: string) => expect.poll(pane, { timeout: 8_000 }).toContain(text);

    const holder = await t.pool.connect();
    let terminalExists = false;
    try {
      tmux("new-session", "-d", "-s", "t", "-x", "160", "-y", "30", "-c", backend, "env", "-i",
        `PATH=${process.env.PATH}`, "TERM=tmux-256color", "DEPLOY_ENV=test", `DATABASE_URL=${url.href}`,
        "INVITATION_REQUIRED=true", "STAFF_NAME=s1", "PS1=K3K$ ", "bash", "--norc", "--noprofile");
      terminalExists = true;
      await waitFor("K3K$");
      type("node --import tsx src/staff/main.ts; echo staff-exit=$?");
      await waitFor("1 open reports");
      type(linked ? "4" : "3");
      await waitFor(linked ? "Type the exact handle" : "Did this person have an account before?");
      type(person?.handle ?? "no");
      await waitFor(linked ? "Type close" : "Type new");

      await holder.query("BEGIN");
      await holder.query("LOCK TABLE invitations IN SHARE MODE");
      type(linked ? "close" : "new");
      await expect.poll(async () => (await t.sql(`SELECT 1 FROM pg_stat_activity
        WHERE datname = current_database() AND application_name = $1 AND wait_event_type = 'Lock'`, [name])).length).toBe(1);
      if (departure === "Ctrl-C") {
        send("C-c");
      } else if (departure === "SIGTERM") {
        const parent = tmux("display-message", "-p", "-t", "t", "#{pane_pid}").trim();
        const pid = Number(execFileSync("ps", ["--ppid", parent, "-o", "pid="], { encoding: "utf8" }).trim().split("\n")[0]);
        expect(pid).toBeGreaterThan(1);
        process.kill(pid, "SIGTERM");
      } else {
        tmux("kill-server");
        terminalExists = false;
      }
      await delay(220);
      await holder.query("COMMIT");

      if (terminalExists) {
        await waitFor(departure === "Ctrl-C" ? "staff-exit=130" : "staff-exit=1");
        expect.soft(pane()).toContain("No code was made.");
        if (linked) expect.soft(pane()).toContain("The old account is closed.");
      }
      await expect.poll(async () => (await t.sql(`SELECT 1 FROM pg_stat_activity
        WHERE datname = current_database() AND application_name = $1`, [name])).length).toBe(0);
      expect.soft(await t.sql("SELECT after_account_id FROM invitations")).toHaveLength(0);
      const actions = (await t.lines()).map((line) => line.action);
      expect.soft(actions).not.toContain("invite");
      if (linked) expect(actions).toContain("close_account");
    } finally {
      await holder.query("ROLLBACK").catch(() => undefined);
      holder.release();
      if (terminalExists) tmux("kill-server");
    }
  });

  it.each(["plain", "linked"] as const)("692: a %s code committed after Ctrl-C is never displayed", async (kind) => {
    const linked = kind === "linked";
    const person = linked ? await t.account() : undefined;
    const name = `k3k_commit_${randomUUID()}`;
    const url = new URL(t.url);
    url.searchParams.set("application_name", name);
    const tmux = (...args: string[]) => execFileSync("tmux", ["-L", name, "-f", "/dev/null", ...args], { encoding: "utf8" });
    const send = (...args: string[]) => tmux("send-keys", "-t", "t", ...args);
    const type = (line: string) => { send("-l", line); send("Enter"); };
    const pane = () => tmux("capture-pane", "-p", "-t", "t");
    const waitFor = async (text: string) => expect.poll(pane, { timeout: 8_000 }).toContain(text);
    await t.sql(`CREATE FUNCTION hold_invitation_commit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      PERFORM pg_advisory_xact_lock(hashtextextended(current_schema(), 0)); RETURN NEW; END $$;
      CREATE CONSTRAINT TRIGGER hold_invitation_commit AFTER INSERT ON invitations DEFERRABLE INITIALLY DEFERRED
      FOR EACH ROW EXECUTE FUNCTION hold_invitation_commit()`);
    const holder = await t.pool.connect();
    let terminalExists = false;
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT pg_advisory_xact_lock(hashtextextended(current_schema(), 0))");
      tmux("new-session", "-d", "-s", "t", "-x", "160", "-y", "30", "-c", backend, "env", "-i",
        `PATH=${process.env.PATH}`, "TERM=tmux-256color", "DEPLOY_ENV=test", `DATABASE_URL=${url.href}`,
        "INVITATION_REQUIRED=true", "STAFF_NAME=s1", "PS1=K3K$ ", "bash", "--norc", "--noprofile");
      terminalExists = true;
      await waitFor("K3K$");
      type("node --import tsx src/staff/main.ts; echo staff-exit=$?");
      await waitFor("1 open reports");
      type(linked ? "4" : "3");
      await waitFor(linked ? "Type the exact handle" : "Did this person have an account before?");
      type(person?.handle ?? "no");
      await waitFor(linked ? "Type close" : "Type new");
      type(linked ? "close" : "new");
      await expect.poll(async () => (await t.sql(`SELECT 1 FROM pg_stat_activity WHERE datname = current_database()
        AND application_name = $1 AND query = 'COMMIT' AND wait_event_type = 'Lock'`, [name])).length).toBe(1);
      send("C-c");
      await delay(220);
      await holder.query("COMMIT");
      await waitFor("staff-exit=130");
      const end = pane();
      expect(end).toContain("A code was stored that nobody saw. Nobody can use it.");
      expect(end).toContain(linked ? "Somebody lost their phone" : "Make an invitation code");
      expect(end.includes("The old account is closed.")).toBe(linked);
      expect(end).not.toContain("Invitation code (valid");
      expect(await t.sql("SELECT after_account_id FROM invitations")).toEqual([{ after_account_id: person?.id ?? null }]);
      expect((await t.lines()).map((line) => line.action)).toContain("invite");
    } finally {
      await holder.query("ROLLBACK").catch(() => undefined);
      holder.release();
      if (terminalExists) tmux("kill-server");
      await t.sql("DROP TRIGGER hold_invitation_commit ON invitations; DROP FUNCTION hold_invitation_commit()");
    }
  });

  it.each(["gate off", "normal exit", "uncertain linked code"] as const)("696: staff command final screen (%s)", async (scenario) => {
    const person = scenario === "uncertain linked code" ? await t.account() : undefined;
    if (person) {
      await t.sql(`CREATE FUNCTION reject_test_invitation() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
        RAISE EXCEPTION 'test invitation commit failed'; END $$;
        CREATE CONSTRAINT TRIGGER reject_test_invitation AFTER INSERT ON invitations DEFERRABLE INITIALLY DEFERRED
        FOR EACH ROW EXECUTE FUNCTION reject_test_invitation()`);
    }
    const socket = `k3k_final_${randomUUID()}`;
    const tmux = (...args: string[]) => execFileSync("tmux", ["-L", socket, "-f", "/dev/null", ...args], { encoding: "utf8" });
    const send = (...args: string[]) => tmux("send-keys", "-t", "t", ...args);
    const type = (line: string) => { send("-l", line); send("Enter"); };
    const pane = () => tmux("capture-pane", "-p", "-t", "t");
    const waitFor = async (line: string) => expect.poll(pane, { timeout: 5_000 }).toContain(line);
    tmux("new-session", "-d", "-s", "t", "-x", "160", "-y", "30", "-c", backend, "env", "-i",
      `PATH=${process.env.PATH}`, "TERM=tmux-256color", "DEPLOY_ENV=test", `DATABASE_URL=${t.url}`,
      `INVITATION_REQUIRED=${scenario !== "gate off"}`, "STAFF_NAME=s1", "PS1=K3K$ ", "bash", "--norc", "--noprofile");
    try {
      await waitFor("K3K$");
      type("node --import tsx src/staff/main.ts; echo staff-exit=$?");
      await waitFor("1 open reports");
      if (scenario === "gate off") {
        type("4");
        await waitFor("INVITATION_REQUIRED is off");
        expect(pane()).not.toContain("Type the exact handle");
      } else if (person) {
        type("4"); await waitFor("Type the exact handle");
        type(person.handle); await waitFor("Type close");
        type("close"); await waitFor("It is not known whether a code was made");
        send("C-c"); await waitFor("staff-exit=130");
        expect(pane()).toContain("The old account is closed. It is not known whether a code was made");
        expect((await t.lines()).map((line) => line.action)).toContain("close_account");
      } else {
        type("3"); await waitFor("Did this person have an account before?");
        type("no"); await waitFor("Type new");
        type("new"); await waitFor("Press Enter when you have written it down");
        send("Enter"); await waitFor("A code was made.");
        type("q"); await waitFor("staff-exit=0");
        expect(pane()).not.toContain("The last decision was done.");
        expect((await t.lines()).map((line) => line.action)).toContain("invite");
      }
    } finally {
      tmux("kill-server");
      if (person) await t.sql("DROP TRIGGER reject_test_invitation ON invitations; DROP FUNCTION reject_test_invitation()");
    }
  });
});
