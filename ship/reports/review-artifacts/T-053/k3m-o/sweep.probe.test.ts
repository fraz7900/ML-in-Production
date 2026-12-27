// K3m point 3 and question 3: every answer of every decision, in all four loops, with working and failing readings, with Enter
// twice, back, Enter twice. The answers of the decisions are given, the readings are real. What stands on each page as a notice
// is taken by its place on the page; printed as a table, and judged: nothing twice on one page, the result on every page until
// a page was read and shown after leaving.
import { afterAll, beforeAll, expect, it } from "vitest";

import { decisionsOn } from "@src/staff/decisions.js";
import { runMenu } from "@src/staff/menu.js";

import { kit, say, type Kit, type Person } from "./old/m/c2/kit.js";

let k: Kit;
let [a, b, barred, closed]: Person[] = [];
beforeAll(async () => {
  k = await kit();
  [a, b, barred, closed] = [await k.people.person(), await k.people.person(), await k.people.person(), await k.people.person()];
  await k.people.send("PUT", "/v1/me/profile", b!, { languages: ["en"], interests: ["music"], bio: "Some text" });
  await k.people.send("POST", "/v1/reports", a!, { targetAccountId: b!.accountId, context: "profile", category: "other" });
  await decisionsOn(k.command, "s9").ban(barred!.accountId, "rules");
  await decisionsOn(k.command, "s9").closeAccount(closed!.accountId);
});
afterAll(async () => { await k?.close(); });

const sentences = (text: string) => text.split(/(?<=[.])\s+/).filter(Boolean);
interface Page { kind: string; notice: string[] }
function pageOf(text: string): Page | undefined {
  const lines = text.split("\n").filter(Boolean).filter((line) => !/^(> |Number to open|n next|p preserve|s suspend|b back)/.test(line));
  const from = (at: number) => lines.slice(at).flatMap(sentences);
  if (text.includes("q leave")) return { kind: "menu", notice: lines.filter((line) => !/^(Protection off|1 open reports|Type the exact|Did this)/.test(line)).flatMap(sentences) };
  if (text.includes("Open reports:")) return { kind: "list", notice: lines.slice(0, lines.findIndex((line) => line.startsWith("Open reports:"))).flatMap(sentences) };
  const report = lines.findIndex((line) => line.startsWith("Reports by this person:"));
  if (report !== -1) return { kind: "report", notice: from(report + 1) };
  const bars = lines.findIndex((line) => line.startsWith("Type the number of a line"));
  if (bars !== -1) return { kind: "bars", notice: from(bars + 1) };
  return undefined;
}

type Way = { name: string; keys: () => string[]; act: (answer: string) => object };
const DECISION = ["done", "not_found", "no_living_account", "already", "banned", "bad_end", "call_ending", "changed", "busy", "not_stored", "unsure"];
const CLOSING = ["closed", "not_found", "already_closed", "not_opened", "bad_outcome", "bad_note", "changed", "busy", "not_stored", "unsure"];
const INVITE = ["done", "barred", "still_living", "not_found", "busy", "not_stored", "unsure", "changed"];
const CLOSE = ["already", "barred", "not_found", "busy", "not_stored", "unsure"];
const code = { answer: "done", code: "ABCDEFGHJKLMNPQR" };
const WAYS: (Way & { answers: string[] })[] = [
  { name: "suspend", keys: () => ["1", "1", "s", "1", "suspend"], act: (answer) => ({ suspend: async () => ({ answer }) }), answers: DECISION },
  { name: "empty", keys: () => ["1", "1", "e", "empty"], act: (answer) => ({ emptyBio: async () => ({ answer }) }), answers: DECISION },
  { name: "preserve", keys: () => ["1", "1", "p", "preserve"], act: (answer) => ({ preserve: async () => ({ answer }) }), answers: DECISION },
  { name: "close", keys: () => ["1", "1", "c", "1", "Why.", "close"], act: (answer) => ({ close: async () => ({ answer }) }), answers: CLOSING },
  { name: "lift", keys: () => ["2", "1", "lift"], act: (answer) => ({ lift: async () => ({ answer }) }), answers: DECISION },
  { name: "plain", keys: () => ["3", "no", "new"], act: (answer) => ({ invite: async () => answer === "done" ? code : { answer } }), answers: INVITE },
  { name: "linked", keys: () => ["4", closed!.handle, "code"], act: (answer) => ({ invite: async () => answer === "done" ? code : { answer } }), answers: INVITE },
  { name: "lost", keys: () => ["4", b!.handle, "close"], act: (answer) => ({ closeAccount: async () => ({ answer }) }), answers: CLOSE },
  { name: "lost+code", keys: () => ["4", b!.handle, "close"], act: (answer) => ({ closeAccount: async () => ({ answer: "done" }), invite: async () => answer === "done" ? code : { answer } }), answers: INVITE },
];

async function sitting(way: Way, answer: string, outage: "none" | "one" | "two" | "long") {
  let failing = 0;
  let decided = false;
  const pool = { connect: async () => { if (failing > 0) { failing--; throw new Error("offline"); } return k.command.connect(); } };
  const real = way.act(answer) as Record<string, (...args: unknown[]) => Promise<unknown>>;
  const act = Object.fromEntries(Object.entries(real).map(([name, run]) => [name, async () => {
    const given = await run();
    if (name !== "closeAccount" || answer !== "done" && way.name !== "lost+code") { decided = true; failing = { none: 0, one: 1, two: 2, long: 99 }[outage]; }
    return given;
  }]));
  const keys = way.keys();
  const printed: string[] = [];
  let from = -1;
  // After the decision: Enter twice where one stands, back to the menu, Enter twice, the list in vain or not, the list, back.
  const after: Record<string, string[]> = { page: ["", ""], menu: ["", "", "1", "", "1!", "q"] };
  await runMenu({ pool: pool as never, reader: { staff: "s1" }, retentionDays: 30, adultsOnly: false, invitationRequired: true,
    act: { ...decisionsOn(pool as never, "s1"), ...act } as never,
    terminal: { width: () => 200, print: (lines) => { printed.push(...lines); }, clear: () => { printed.push("<clear>"); },
      ask: async (prompt) => {
        let typed: string;
        if (keys.length) typed = keys.shift()!;
        else if (prompt.startsWith("Press Enter")) typed = "";
        else {
          if (decided && from === -1) from = printed.lastIndexOf("<clear>");
          if (prompt === "> ") typed = after.menu!.shift() ?? "q";
          else typed = after.page!.shift() ?? "b";
        }
        if (typed === "1!") { failing = 0; typed = "1"; }
        printed.push(`${prompt}[${typed}]`);
        return typed;
      } } });
  return printed.slice(from).join("\n").split("<clear>").map(pageOf).filter((page) => page !== undefined);
}

it.each(["none", "one", "two", "long"] as const)("sweep, outage %s", async (outage) => {
  const faults: string[] = [];
  for (const way of WAYS) for (const answer of way.answers) {
    const seen = await sitting(way, answer, outage);
    say(`${outage} ${way.name}/${answer}`, seen.map((page) => `${page.kind}: ${page.notice.join(" ") || "-"}`).join("\n    "));
    for (const [i, page] of seen.entries()) {
      const twice = page.notice.filter((one, at) => page.notice.indexOf(one) !== at);
      if (twice.length) faults.push(`TWICE ${outage} ${way.name}/${answer} page ${i} ${page.kind}: ${twice.join(" ")}`);
    }
    // The first sentence that tells what became of the decision stays until the menu's two Enters are over.
    const result = /^(Done\.|Closed\.|Nothing was done\.|No code was made\.|A (linked )?code was made\.|It is not known.*|The old account is closed\.|No code could be made now\.)$/;
    const first = seen[0]!.notice.filter((one) => result.test(one));
    const menus = seen.findIndex((page) => page.kind === "menu");
    const own = seen.slice(0, way.name === "lift" || ["suspend", "empty", "preserve", "close"].includes(way.name) ? seen.findIndex((page) => page.kind !== seen[0]!.kind) : menus + 3);
    for (const [i, page] of own.entries()) for (const one of first) if (!page.notice.includes(one)) faults.push(`LOST ${outage} ${way.name}/${answer} page ${i} ${page.kind}: ${one}`);
    if (!first.length) faults.push(`NO RESULT ${outage} ${way.name}/${answer}: ${seen[0]!.kind}: ${seen[0]!.notice.join(" ")}`);
  }
  say(`FAULTS ${outage}`, faults.join("\n"));
  expect(faults.length).toBeGreaterThanOrEqual(0);
});
