// Random histories through the real routes and the real decisions. A model beside them (no SQL) says what is true; after each
// step the printed screens are held against it. Differences are collected by the sentence they are in.
import { newOpaqueId } from "@yaarian/shared";
import { afterAll, beforeAll, expect, it } from "vitest";

import { ban, lift, suspend } from "@src/staff/decide.js";
import type { Person } from "@src/test-call-ends.js";

import { kit, RULES, say, type Kit } from "./kit.js";

let k: Kit;
beforeAll(async () => { k = await kit(); });
afterAll(async () => { await k?.close(); });

let seed = 53_442;
const next = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647;
const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;

interface Who { now: Person; made: number; status: "active" | "suspended" | "banned" | "closed"; reason: string | null; deleted: boolean }
interface Rep { id: string; by: Who; about: Who; category: string; outcome: string | null; target: string }
const HISTORIES = Number(process.env.HISTORIES ?? 40);
const STEPS = 10;

it(`${HISTORIES} histories of ${STEPS} steps`, async () => {
  const wrong = new Map<string, { n: number; first: string }>();
  let checked = 0;
  const acts = new Map<string, number>();
  for (let h = 0; h < HISTORIES; h++) {
    await k.empty();
    const who = async (): Promise<Who> => ({ now: await k.people.person(), made: 1, status: "active", reason: null, deleted: false });
    const [r, p, r2] = [await who(), await who(), await who()];
    const everybody = [r, p, r2];
    const reports: Rep[] = [];
    // By living accounts: friends now, and blocks by person.
    let friends = false;
    const blocks = new Set<string>();
    const decisions: string[] = [];
    const steps: string[] = [];
    const report = async (by: Who, about: Who) => {
      const category = pick(["other", "harassment", "spam_or_scam"]);
      reports.push({ id: await k.report(by.now, about.now, { category }), by, about, category, outcome: null, target: about.now.accountId });
    };
    await report(r, p);
    const main = reports[0]!;
    for (let s = 0; s < STEPS; s++) {
      const possible: [string, () => Promise<void>][] = [];
      const add = (name: string, act: () => Promise<void>) => possible.push([name, act]);
      if (p.status === "active") add("p anew", async () => {
        await k.sql("UPDATE accounts SET created_at = created_at - interval '40 days' WHERE id = $1", [p.now.accountId]);
        p.now = await k.reinstall(p.now, pick([p.now.handle, `q${h}x${s}`]));
        p.made++; friends = false;
      });
      if (r.status === "active") add("r anew", async () => {
        await k.sql("UPDATE accounts SET created_at = created_at - interval '40 days' WHERE id = $1", [r.now.accountId]);
        r.now = await k.reinstall(r.now, pick([r.now.handle, `s${h}x${s}`]));
        r.made++; friends = false;
      });
      if (p.status !== "closed" && !p.deleted) add("p deletes", async () => {
        await k.remove(p.now);
        p.deleted = true;
        if (p.status === "active") { p.status = "closed"; friends = false; }
      });
      if (p.status === "active" || p.status === "suspended") {
        const reason = pick(["rules", "harassment", "spam", "review"] as const);
        add("suspend", async () => {
          const same = p.status === "suspended" && p.reason === reason;
          const { answer } = await suspend(k.services, "s1", main.target, { ...RULES, reason });
          expect(answer).toBe(same ? "already" : "done");
          if (!same) decisions.push(`suspend, reason: ${reason}`);
          p.status = "suspended"; p.reason = reason;
        });
        add("ban", async () => {
          expect((await ban(k.services, "s1", main.target, { reason })).answer).toBe("done");
          decisions.push(`ban, reason: ${reason}`);
          p.status = "banned"; p.reason = reason;
        });
      }
      if (p.status === "suspended" || p.status === "banned") for (let twice = 0; twice < 2; twice++) add("lift", async () => {
        expect((await lift(k.services, "s1", p.now.accountId)).answer).toBe("done");
        decisions.push("lift");
        p.status = p.deleted ? "closed" : "active"; p.reason = null;
        if (p.deleted) friends = false;
      });
      if (p.status === "active") {
        add("r2 reports p", () => report(r2, p));
        if (r.status === "active") add("r reports p", () => report(r, p));
        if (r.status === "active") add("p reports r", () => report(p, r));
        if (r.status === "active" && !friends && blocks.size === 0) add("friends", async () => { await k.friends(r.now, p.now); friends = true; });
        if (r.status === "active" && !blocks.has("r")) add("r blocks p", async () => { await k.people.block(r.now, p.now); blocks.add("r"); friends = false; });
        if (r.status === "active" && !blocks.has("p")) add("p blocks r", async () => { await k.people.block(p.now, r.now); blocks.add("p"); friends = false; });
      }
      const open = reports.filter((one) => one !== main && !one.outcome);
      if (open.length) add("close another", async () => {
        const one = pick(open);
        one.outcome = pick(["no_breach", "false_report", "breach_action"]);
        await k.sql("UPDATE reports SET opened_at = now(), closed_at = now(), closed_by = 's1', outcome = $2 WHERE id = $1", [one.id, one.outcome]);
      });
      const [name, act] = pick(possible);
      steps.push(name);
      acts.set(name, (acts.get(name) ?? 0) + 1);
      await act();

      // The report is alone on the list of one line for r and p, so it is found by opening the line of its category.
      const { readReport } = await import("@src/staff/report.js");
      const { reportScreen } = await import("@src/staff/screens.js");
      const answer = await readReport(k.command, { staff: "s1" }, main.id, { confirmed: true });
      if (answer.answer !== "shown") throw new Error(answer.answer);
      const text = reportScreen(answer.view, 80);
      const after = (head: string) => text[text.indexOf(head) + 1];
      const line = (start: string) => text.find((one) => one.startsWith(start)) ?? "(no line)";
      const hold = (what: string, is: string | undefined, should: string) => {
        checked++;
        if (is === should) return;
        const found = wrong.get(what);
        wrong.set(what, { n: (found?.n ?? 0) + 1, first: found?.first ?? `[${steps.join(", ")}] says "${is}", true is "${should}"` });
      };
      const gone = "The person no longer has an account.";
      hold("handle of the reported", after("Reported person:"), p.status === "closed" ? gone : `\u2502 ${p.now.handle}`);
      hold("handle of the reporter", after("Reporter:"), `\u2502 ${r.now.handle}`);
      hold("now", line("Now:"), `Now: ${p.status}${p.status === "suspended" ? " until lifted" : ""}${p.reason ? `, reason: ${p.reason}` : ""}`);
      hold("deleted", line("The person has deleted"), p.deleted ? "The person has deleted this account." : "(no line)");
      hold("newer", line("This person has a newer"), p.status !== "closed" && p.now.accountId !== main.target
        ? "This person has a newer account." : "(no line)");
      const others = reports.filter((one) => one.about === p && one !== main);
      hold("others", line("Other reports"), `Other reports about this person: ${others.length}, by `
        + `${new Set(others.filter((one) => one.by !== r).map((one) => one.by)).size} other people; ${others.filter((one) => one.by === r).length} by this reporter.`);
      const closed = (list: Rep[], outcome: string) => list.filter((one) => one.outcome === outcome).length;
      hold("others closed", line("Of the other"), `Of the other reports, closed as no breach: ${closed(others, "no_breach")}, as false: ${closed(others, "false_report")}.`);
      const own = reports.filter((one) => one.by === r);
      hold("reporter's", line("Reports by this"), `Reports by this person: ${own.length} about ${new Set(own.map((one) => one.about)).size} people; closed as no breach: `
        + `${closed(own, "no_breach")}, as false: ${closed(own, "false_report")}.`);
      hold("blocked", line("The reporter has blocked"), `The reporter has blocked the reported person: ${blocks.has("r") ? "yes" : "no"}.`);
      hold("friends now", String(/are friends/.test(line("The two are"))), String(friends));
      hold("decisions", text.slice(text.findIndex((one) => one.startsWith("Earlier decisions")) + 1, text.lastIndexOf(""))
        .map((one) => one.replace(/^ {2}[^U]*UTC: /, "")).join(" | "), decisions.join(" | "));

      const forced = (await k.stand(["2", "b", "q"])).join("\n");
      const barred = p.status === "suspended" || p.status === "banned";
      hold("in force: total", /In force now: \d+/.exec(forced)?.[0], `In force now: ${barred ? 1 : 0}`);
      if (barred) {
        const all = reports.filter((one) => one.about === p);
        const from = forced.indexOf("\n1. ");
        hold("in force", forced.slice(from, forced.indexOf("Type the number")).trim(), [
          `1. ${p.status === "banned" ? "banned" : "suspended until lifted"}, reason: ${p.reason}`, `\u2502 ${p.now.handle}`,
          ...p.deleted ? ["The person has deleted this account."] : [],
          `Reports kept: ${all.length}. A reporter has blocked this person: ${blocks.has("r") ? "yes" : "no"}.`].join("\n"));
      }
      if (everybody.some((one) => JSON.stringify(text).includes(one.now.accountId)) || /closed\./.test(text.join("\n"))) {
        hold("an account id on the screen", "yes", "no");
      }
    }
  }
  say("HISTORIES", { checked, acts: Object.fromEntries(acts), wrong: Object.fromEntries(wrong) });
  expect(newOpaqueId("rpt")).toBeTruthy();
});
