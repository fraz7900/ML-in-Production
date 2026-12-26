// Random histories through the real routes and the real decisions (after round 1's probe). A model beside them (no SQL) says
// what is true; after each step the printed screens AND the confirmations are held against it. New here: every friendship with
// its end, and what the confirmation of a suspension, a ban and a lift says.
import { afterAll, beforeAll, expect, it } from "vitest";

import { ban, lift, suspend } from "@src/staff/decide.js";
import type { Person } from "@src/test-call-ends.js";

import { decisionsOn, kit, RULES, say, type Kit } from "./kit.js";

let k: Kit;
beforeAll(async () => { k = await kit(); });
afterAll(async () => { await k?.close(); });

let seed = Number(process.env.SEED ?? 53_546);
const next = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647;
const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;

interface Who { now: Person; status: "active" | "suspended" | "banned" | "closed"; reason: string | null; deleted: boolean }
interface Rep { id: string; by: Who; about: Who; category: string; outcome: string | null; target: string }
// Every friendship that was ever there, in order, with how it ended.
interface Ship { end: "none" | "closed" | "removed"; endedAt: number }
const HISTORIES = Number(process.env.HISTORIES ?? 40);
const STEPS = 10;
const gone = /^(The person no longer has an account\.|This account is closed\. If the person has registered again, that is not seen here\.)$/;
const plural = (line: string) => line.replace(/\b1 other person\b/g, "1 other people").replace(/\b1 person\b/g, "1 people");

it(`${HISTORIES} histories of ${STEPS} steps`, async () => {
  const wrong = new Map<string, { n: number; first: string }>();
  let checked = 0;
  const acts = new Map<string, number>();
  for (let h = 0; h < HISTORIES; h++) {
    await k.empty();
    const who = async (): Promise<Who> => ({ now: await k.people.person(), status: "active", reason: null, deleted: false });
    const [r, p, r2] = [await who(), await who(), await who()];
    const reports: Rep[] = [];
    const ships: Ship[] = [];
    let clock = 0;
    const current = () => ships.find((one) => one.end === "none");
    const endShip = (how: "closed" | "removed") => { const one = current(); if (one) { one.end = how; one.endedAt = ++clock; } };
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
        endShip("closed");
      });
      if (r.status === "active") add("r anew", async () => {
        await k.sql("UPDATE accounts SET created_at = created_at - interval '40 days' WHERE id = $1", [r.now.accountId]);
        r.now = await k.reinstall(r.now, pick([r.now.handle, `s${h}x${s}`]));
        endShip("closed");
      });
      if (p.status !== "closed" && !p.deleted) add("p deletes", async () => {
        await k.remove(p.now);
        p.deleted = true;
        endShip("closed");
        if (p.status === "active") p.status = "closed";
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
      });
      if (p.status === "active") {
        add("r2 reports p", () => report(r2, p));
        add("r reports p", () => report(r, p));
        add("p reports r", () => report(p, r));
        if (!current() && blocks.size === 0) for (let twice = 0; twice < 3; twice++) add("friends", async () => {
          await k.friends(r.now, p.now); ships.push({ end: "none", endedAt: 0 });
        });
        if (!blocks.has("r")) add("r blocks p", async () => { await k.people.block(r.now, p.now); blocks.add("r"); endShip("removed"); });
        if (!blocks.has("p")) add("p blocks r", async () => { await k.people.block(p.now, r.now); blocks.add("p"); endShip("removed"); });
        if (blocks.size) add("blocks taken away", async () => { await k.sql("DELETE FROM blocks"); blocks.clear(); });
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

      const { readReport } = await import("@src/staff/report.js");
      const { reportScreen } = await import("@src/staff/screens.js");
      const { decideOnReport, liftFrom, reportChoices } = await import("@src/staff/decisions.js");
      const { inForce } = await import("@src/staff/read.js");
      const answer = await readReport(k.command, { staff: "s1" }, main.id, { confirmed: true });
      if (answer.answer !== "shown") throw new Error(answer.answer);
      const text = reportScreen(answer.view, 80);
      const after = (head: string, from = text) => from[from.indexOf(head) + 1];
      const line = (start: string, from = text) => from.find((one) => one.startsWith(start)) ?? "(no line)";
      const hold = (what: string, is: string | undefined, should: string | RegExp) => {
        checked++;
        const found = plural(is ?? "");
        if (typeof should === "string" ? found === should : should.test(found)) return;
        const before = wrong.get(what);
        wrong.set(what, { n: (before?.n ?? 0) + 1, first: before?.first ?? `[${steps.join(", ")}] says "${is}", true is "${should}"` });
      };
      const barred = p.status === "suspended" || p.status === "banned";
      const newer = p.status !== "closed" && p.now.accountId !== main.target;
      hold("handle of the reported", after("Reported person:"), p.status === "closed" ? gone : `\u2502 ${p.now.handle}`);
      hold("handle of the reporter", after("Reporter:"), `\u2502 ${r.now.handle}`);
      hold("now", line("Now:"), `Now: ${p.status}${p.status === "suspended" ? " until lifted" : ""}${p.reason ? `, reason: ${p.reason}` : ""}`);
      hold("deleted", line("The person has deleted"), p.deleted ? "The person has deleted this account." : "(no line)");
      hold("newer", line("This person has a newer"), newer ? "This person has a newer account." : "(no line)");
      const others = reports.filter((one) => one.about === p && one !== main);
      hold("others", line("Other reports"), `Other reports about this person: ${others.length}, by `
        + `${new Set(others.filter((one) => one.by !== r).map((one) => one.by)).size} other people; ${others.filter((one) => one.by === r).length} by this reporter.`);
      const closed = (list: Rep[], outcome: string) => list.filter((one) => one.outcome === outcome).length;
      hold("others closed", line("Of the other"), `Of the other reports, closed as no breach: ${closed(others, "no_breach")}, as false: ${closed(others, "false_report")}.`);
      const own = reports.filter((one) => one.by === r);
      hold("reporter's", line("Reports by this"), `Reports by this person: ${own.length} about ${new Set(own.map((one) => one.about)).size} people; closed as no breach: `
        + `${closed(own, "no_breach")}, as false: ${closed(own, "false_report")}.`);
      hold("blocked", line("The reporter has blocked"), `The reporter has blocked the reported person: ${blocks.has("r") ? "yes" : "no"}.`);
      hold("decisions", text.slice(text.findIndex((one) => one.startsWith("Earlier decisions")) + 1, text.lastIndexOf(""))
        .map((one) => one.replace(/^ {2}[^U]*UTC: /, "")).join(" | "), decisions.join(" | "));

      // The friendship: present, or the last one that ended and how it ended.
      const friendly = text.find((one) => /^The two |^No friendship/.test(one)) ?? "(no line)";
      const kind = friendly.startsWith("No friendship") ? "never" : friendly.startsWith("The two are friends since") ? "present"
        : /until the account was closed/.test(friendly) ? "closed" : /^The two were friends from/.test(friendly) ? "removed" : friendly;
      const last = [...ships].sort((a, b) => b.endedAt - a.endedAt)[0];
      hold("friends: now or not", String(kind === "present"), String(Boolean(current())));
      if (!current()) hold("friends: ever or never", String(kind === "never"), String(ships.length === 0));
      if (!current() && last) hold("friends: how the last one ended", kind, last.end);
      if (current()) hold("friends: hidden while barred", String(/does not see/.test(friendly)), String(barred));

      // The confirmations, each answered with something else than the word.
      const told: string[] = [];
      const deciding = { pool: k.command, reader: { staff: "s1" }, adultsOnly: false, act: decisionsOn(k.command, "s1"),
        terminal: { width: () => 80, clear: () => undefined, print: (out: string[]) => { told.push(...out); },
          ask: async (prompt: string) => prompt.startsWith("Reason") ? "1" : "no" } };
      const confirm = (what: string) => {
        hold(`${what}: about`, after("About:", told), `\u2502 ${p.now.handle}`);
        hold(`${what}: now`, line("The person is", told), `The person is ${p.status} now.`);
        hold(`${what}: reason now`, line("Current reason", told), p.reason ? `Current reason: ${p.reason}.` : "(no line)");
        told.length = 0;
      };
      for (const { word } of reportChoices(answer.view)) if (word === "suspend" || word === "ban") {
        await decideOnReport(deciding, answer.view, word);
        hold(`${word}: newer`, line("This is a newer", told), newer ? "This is a newer account of the same phone." : "(no line)");
        if (word === "ban") hold("ban: deleted", line("The person has deleted", told), p.deleted ? "The person has deleted this account." : "(no line)");
        confirm(word);
      }
      const forced = await inForce(k.command, { staff: "s1" });
      if (forced.answer !== "shown") throw new Error(forced.answer);
      hold("in force: total", String(forced.view.total), String(barred ? 1 : 0));
      if (barred) {
        await liftFrom(deciding, forced.view.list[0]!);
        hold("lift: deleted", String(told.some((one) => one.includes("closes it for good"))), String(p.deleted));
        hold("lift: a reporter has blocked", line("A reporter has blocked", told), `A reporter has blocked this person: ${blocks.has("r") ? "yes" : "no"}.`);
        confirm("lift");
      }
    }
  }
  say("HISTORIES", { checked, acts: Object.fromEntries(acts), wrong: Object.fromEntries(wrong) });
  expect.soft(Object.fromEntries(wrong)).toEqual({});
});
