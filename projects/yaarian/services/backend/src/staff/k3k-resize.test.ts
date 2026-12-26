import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

import { skipDbTests } from "../test-db.js";
import { readFixtures } from "./test-read-fixtures.js";

const backend = new URL("../../", import.meta.url).pathname;

describe.skipIf(skipDbTests)("staff command width after foregrounding", { timeout: 30_000 }, () => {
  const t = readFixtures();

  it.each([
    { finding: 465, width: 18 },
    { finding: 712, width: 80 },
    { finding: "unchanged", width: 160 },
    { finding: "ordinary resize", width: 80 },
    { finding: "report outcome", width: 80 },
    { finding: "reason choice", width: 80 },
  ])("$finding: resumes the staff command at $width columns", async ({ finding, width }) => {
    const person = await t.account();
    const report = finding === "report outcome" || finding === "reason choice";
    if (report) await t.report(await t.account(), person, { text: "Words on the preserved report" });
    const socket = `k3k_resize_${randomUUID()}`;
    const tmux = (...args: string[]) => execFileSync("tmux", ["-L", socket, "-f", "/dev/null", ...args], { encoding: "utf8" });
    const send = (...args: string[]) => tmux("send-keys", "-t", "t", ...args);
    const type = (line: string) => { send("-l", line); send("Enter"); };
    const pane = () => tmux("capture-pane", "-pJ", "-t", "t");
    const waitFor = (line: string) => expect.poll(pane, { timeout: 5_000 }).toContain(line);
    const actions = async () => (await t.lines()).map((line) => line.action);
    tmux("new-session", "-d", "-s", "t", "-x", "160", "-y", "30", "-c", backend, "env", "-i",
      `PATH=${process.env.PATH}`, "TERM=tmux-256color", "DEPLOY_ENV=test", `DATABASE_URL=${t.url}`,
      "INVITATION_REQUIRED=true", "STAFF_NAME=s1", "PS1=K3K$ ", "bash", "--norc", "--noprofile");
    try {
      await waitFor("K3K$");
      type("node --import tsx src/staff/main.ts; echo staff-exit=$?");
      await waitFor("1 open reports");
      if (report) {
        type("1"); await waitFor("Number to open");
        type("1"); await waitFor("p preserve");
        if (finding === "reason choice") {
          type("s"); await waitFor("Reason: (Enter: 1)");
        } else {
          type("p"); await waitFor("Type preserve");
          type("preserve"); await waitFor("Done.");
        }
      } else {
        type("4"); await waitFor("Type the exact handle");
        type(person.handle); await waitFor("Type close");
      }
      if (finding !== "ordinary resize") {
        send("C-z");
        await waitFor("Stopped");
      }
      if (width !== 160) tmux("resize-window", "-t", "t", "-x", String(width));
      expect(tmux("display-message", "-p", "-t", "t", "#{pane_width}").trim()).toBe(String(width));
      if (finding !== "ordinary resize") type("fg");
      await expect.poll(() => /Press Enter|Type close|Window is too narrow/.test(pane())).toBe(true);
      const resumed = pane();
      if (finding === "reason choice") {
        send("Enter");
        await expect.poll(() => /Nothing was done|Type suspend/.test(pane())).toBe(true);
        expect(pane()).toContain("Nothing was done.");
        expect(pane()).not.toContain("Type suspend");
        expect(await actions()).not.toContain("suspend");
      } else if (report) {
        send("Enter");
        await waitFor("Words on the preserved report");
        expect(pane()).toContain("Done.");
        expect(pane()).not.toContain("Nothing was done.");
        expect((await actions()).filter((action) => action === "preserve")).toHaveLength(1);
      } else if (width === 160) {
        expect(resumed).toContain("Press Enter to read the page again.");
        expect(resumed).not.toContain("Type close");
        expect(resumed).not.toContain(person.handle);
        send("Enter");
        await expect.poll(() => /Nothing was done/.test(pane())).toBe(true);
      } else if (finding === "ordinary resize") {
        expect(resumed).toContain("Type close");
        expect(resumed).toContain(person.handle);
        type("close");
        await waitFor("Press Enter when you have written it down");
        expect(await actions()).toContain("close_account");
      } else {
        expect.soft(resumed).toContain(width === 18 ? "Window is too narrow" : "Press Enter to read the page again.");
        expect.soft(resumed).not.toContain(person.handle);
        expect.soft(resumed).not.toContain("Type close");
        // The old question must stay cancelled even after returning to its original width.
        if (width === 18) tmux("resize-window", "-t", "t", "-x", "160");
        type("close");
        await expect.poll(() => /Nothing was done|written it down/.test(pane())).toBe(true);
        expect.soft(await actions()).not.toContain("close_account");
        expect.soft(await actions()).not.toContain("invite");
        expect(pane()).toContain("Nothing was done.");
      }
    } finally {
      tmux("kill-server");
    }
  });
});
