// T-053 K3b2: the decisions of the command. One screen says what happens and what does not come back, about whom; the word
// shown is then typed. Only this file reaches decide.ts.
import type { AccountStatusReason } from "@yaarian/shared";
import type { Pool } from "pg";

import { framed, MIN_WIDTH, type Theirs } from "./clean-text.js";
import { Delivery } from "../delivery.js";
import { ban, lift, preserve, suspend, type Decision } from "./decide.js";
import { stateNow, type InForce, type Reader } from "./read.js";
import type { ReportView } from "./report.js";
import type { Terminal } from "./terminal.js";

export interface Decisions {
  suspend: (accountId: string, reason: AccountStatusReason) => Promise<Decision>;
  ban: (accountId: string, reason: AccountStatusReason) => Promise<Decision>;
  lift: (accountId: string) => Promise<Decision>;
  preserve: (reportId: string) => Promise<Decision>;
}

export function decisionsOn(pool: Pool, staff: string): Decisions {
  // The command sends nothing itself: the running server hears what a decision says (tell.ts).
  const services = { pool, delivery: new Delivery(undefined) };
  return {
    // No end on a date: nothing ends a suspension when its time is over. Offer a day only once the server has that loop
    // (T-053 S3).
    suspend: (id, reason) => suspend(services, staff, id, { reason, until: "until_lifted" }),
    ban: (id, reason) => ban(services, staff, id, { reason }),
    lift: (id) => lift(services, staff, id),
    preserve: (id) => preserve(services, staff, id),
  };
}

export interface Deciding { terminal: Terminal; pool: Pool; reader: Reader; adultsOnly: boolean; act: Decisions }

const GRAVE = ["minor_safety", "threats_or_violence", "self_harm"];
const REASONS: Record<AccountStatusReason, string> = {
  rules: "our rules", harassment: "harassment", spam: "spam", review: "review", adults_only: "adults only",
};
const ANSWERS: Record<Decision["answer"], string> = {
  done: "Done.",
  not_found: "That is not there any more. Nothing was done.",
  no_living_account: "The person no longer has an account. Nothing was done.",
  already: "Already so. Nothing was done.",
  banned: "The person is banned. Nothing was done.",
  bad_end: "That end is not possible. Nothing was done.",
  call_ending: "A call of this person is just being ended. Nothing was done. Try again in a few seconds. "
    + "The server must be running for it.",
  busy: "Busy. Nothing was done. Try again.",
  not_stored: "It did not work. Nothing was done.",
  unsure: "It is not known whether it was done.",
};
const NOTHING = ["Nothing was done."];

// For a grave case the only word is "our rules": a word used for grave cases alone would be a warning (account-status.ts).
function offered(category: string, adultsOnly: boolean): AccountStatusReason[] {
  if (!GRAVE.includes(category)) return ["rules", "harassment", "spam", "review"];
  return category === "minor_safety" && adultsOnly ? ["rules", "adults_only"] : ["rules"];
}

async function chooseReason({ terminal, adultsOnly }: Deciding, category: string): Promise<AccountStatusReason | undefined> {
  const reasons = offered(category, adultsOnly);
  if (reasons.length === 1) return reasons[0];
  const list = reasons.map((reason, i) => `${i + 1} ${REASONS[reason]}`).join("   ");
  const choice = await terminal.ask(`Reason: ${list}   (Enter: 1) `);
  return reasons[Number(choice || "1") - 1];
}

const typed = async ({ terminal }: Deciding, lines: string[], word: string) => {
  terminal.print(["", ...lines]);
  return await terminal.ask(`Type ${word} to do it, or anything else to go back: `) === word;
};

const nameOf = (deciding: Deciding, handle: Theirs | null) => handle
  ? framed(handle, Math.max(deciding.terminal.width(), MIN_WIDTH)) : ["(a person with no account)"];

async function answered(deciding: Deciding, about: { accountId: string } | { reportId: string },
  decision: Decision): Promise<string[]> {
  const lines = [ANSWERS[decision.answer]];
  if (decision.successor !== undefined) lines.push("The decision is about the newer account of the person.");
  if (decision.answer !== "unsure") return lines;
  const now = await stateNow(deciding.pool, deciding.reader, about);
  if (now.answer !== "shown") return [...lines, "What is true now cannot be read. Look again before doing anything."];
  const { view } = now;
  if ("gone" in view) return [...lines, "Now it is not there any more."];
  return [...lines, "status" in view ? `Now the person is ${view.status}.`
    : `Now the report is ${view.preserved ? "" : "not "}preserved.`];
}

const BARS: Record<"suspend" | "ban", string[]> = {
  suspend: ["Suspend this person until it is lifted. This command cannot end it on a date."],
  ban: ["Ban this person. Only a lift ends a ban."],
};
const BOTH = [
  "To friends, to people with an open request and to somebody in a call it looks like a block, while it lasts.",
  "Open requests end, and a running call ends. Ended calls and requests do not come back.",
];

// What can be decided on a report, by the letter typed.
export function reportChoices(view: ReportView): { letter: string; word: "preserve" | "suspend" | "ban" }[] {
  const { handle, status } = view.reported;
  return [
    ...view.preserved ? [] : [{ letter: "p", word: "preserve" as const }],
    ...handle && status === "active" ? [{ letter: "s", word: "suspend" as const }] : [],
    ...handle && status !== "banned" ? [{ letter: "x", word: "ban" as const }] : [],
  ];
}

async function preserveFrom(deciding: Deciding, view: ReportView): Promise<string[]> {
  const sure = await typed(deciding, ["Preserve this report. It is kept at least 365 days and is not deleted on its own.",
    "This cannot be undone."], "preserve");
  if (!sure) return NOTHING;
  return answered(deciding, { reportId: view.reportId }, await deciding.act.preserve(view.reportId));
}

export async function decideOnReport(deciding: Deciding, view: ReportView, word: "preserve" | "suspend" | "ban"):
  Promise<string[]> {
  if (word === "preserve") return preserveFrom(deciding, view);
  const reason = await chooseReason(deciding, view.category);
  if (!reason) return NOTHING;
  const { accountId, handle, status } = view.reported;
  const sure = await typed(deciding, [...BARS[word], ...BOTH, "About:", ...nameOf(deciding, handle),
    `The person is ${status} now.`, `Reason: ${REASONS[reason]}.`], word);
  if (!sure) return NOTHING;
  return answered(deciding, { accountId }, await deciding.act[word](accountId, reason));
}

export async function liftFrom(deciding: Deciding, line: InForce["list"][number]): Promise<string[]> {
  const blocked = line.reporterBlocked === null ? "not known" : line.reporterBlocked ? "yes" : "no";
  const sure = await typed(deciding, [
    line.deletedByPerson ? "The person has deleted this account. Lifting closes it for good."
      : "Lift. The account can be used again.",
    "Nothing that ended comes back.", "About:", ...nameOf(deciding, line.handle), `The person is ${line.status} now.`,
    `A reporter has blocked this person: ${blocked}.`], "lift");
  if (!sure) return NOTHING;
  return answered(deciding, { accountId: line.accountId }, await deciding.act.lift(line.accountId));
}
