// T-053 K3b2: the decisions of the command. One screen says what happens and what does not come back, about whom; the word
// shown is then typed. Only this file reaches decide.ts.
import type { AccountStatusReason } from "@yaarian/shared";
import type { Pool } from "pg";

import { transactWithin } from "../budget.js";
import { Delivery } from "../delivery.js";
import { HttpError } from "../http.js";
import { framed, MIN_WIDTH, type Theirs } from "./clean-text.js";
import { TOO_NARROW, tooNarrow } from "./screens.js";
import type { Services } from "../services.js";
import { closeForPerson, makeInvitation, type CloseResult, type InviteConfirmation, type InviteResult } from "./codes.js";
import { ban, DECISION_BUDGET_MS, emptyBio, lift, preserve, suspend,type Decision, type ExpectedAccount } from "./decide.js";
import { accountStateNow, readAccountConfirm, readReportConfirm, stateNow, type InForce, type Reader } from "./read.js";
import type { ReportView } from "./report.js";
import { closeReport, REPORT_OUTCOMES, type ReportOutcome } from "./store.js";
import type { Terminal } from "./terminal.js";

// As migration 037 has it, counted in characters.
const NOTE_MAX = 500;

export type DecisionProgress = "idle" | "running" | "done" | "not_done" | "not_known" | "code_not_made"
  | "already_closed"
  | "closed_no_code" | "closed_code_unknown" | "closed_code_unavailable" | "closed_code_lookup"
  | "code_unseen" | "linked_code_unseen" | "closed_code_unseen";
export interface DecisionOutcome { shown: string[]; kept: string[] }
const outcomeOf = (shown: string[], kept: string[] = shown): DecisionOutcome => ({ shown, kept });
const flattenOutcome = (outcome: DecisionOutcome): string[] => outcome.shown;
export interface ExpectedReport { preserved: boolean; closed: boolean }

export interface Decisions {
  suspend: (accountId: string, reason: AccountStatusReason, expected?: ExpectedAccount) => Promise<Decision>;
  ban: (accountId: string, reason: AccountStatusReason, expected?: ExpectedAccount) => Promise<Decision>;
  lift: (accountId: string, expected?: ExpectedAccount) => Promise<Decision>;
  preserve: (reportId: string, expected?: { preserved: boolean; closed: boolean }) => Promise<Decision>;
  close: (reportId: string, outcome: ReportOutcome, note: string, expected?: ExpectedReport) => Promise<Closing>;
  emptyBio: (accountId: string, seen: string, expectedAccountId?: string) => Promise<Decision>;
  invite: (after: string | "nobody", days?: number, confirmation?: InviteConfirmation) => Promise<InviteResult>;
  closeAccount: (accountId: string) => Promise<CloseResult>;
}

export interface Closing {
  answer: Awaited<ReturnType<typeof closeReport>> | "changed" | "busy" | "not_stored" | "unsure";
}

// A closing as one transaction, with decide.ts's rule for an outcome that nothing says: only what wrote can be `unsure`.
async function close(pool: Pool, staff: string, reportId: string, outcome: ReportOutcome, note: string,
  expected?: ExpectedReport): Promise<Closing> {
  let wrote = false;
  try {
    return await transactWithin(pool, DECISION_BUDGET_MS, async (db) => {
      const answer = await closeReport(db, staff, reportId, outcome, note, expected);
      wrote = answer === "closed";
      return { answer };
    });
  } catch (error) {
    if (wrote) return { answer: "unsure" };
    return { answer: error instanceof HttpError && error.status === 503 ? "busy" : "not_stored" };
  }
}

export function decisionsOn(pool: Pool, staff: string): Decisions {
  // The command sends nothing itself: the running server hears what a decision says (tell.ts).
  const services = { pool, delivery: new Delivery(undefined) };
  return {
    // No end on a date: nothing ends a suspension when its time is over. Offer a day only once the server has that loop
    // (T-053 S3).
    suspend: (id, reason, expected) => suspend(services, staff, id, { reason, until: "until_lifted", expected }),
    ban: (id, reason, expected) => ban(services, staff, id, { reason, expected }),
    lift: (id, expected) => lift(services, staff, id, expected),
    preserve: (id, expected) => preserve(services, staff, id, expected),
    close: (id, outcome, note, expected) => close(pool, staff, id, outcome, note, expected),
    emptyBio: (id, seen, expectedAccountId) => emptyBio(services, staff, id, seen, expectedAccountId),
    invite: (after, days = 14, confirmation) => makeInvitation(services, staff, { days, after, ...confirmation }),
    closeAccount: (accountId) => closeForPerson(services as Services, staff, accountId),
  };
}

export interface Deciding {
  terminal: Terminal; pool: Pool; reader: Reader; adultsOnly: boolean; act: Decisions;
  onDecision?: (state: DecisionProgress) => void;
}

const GRAVE = ["minor_safety", "threats_or_violence", "self_harm"];
const REASONS: Record<AccountStatusReason, string> = {
  rules: "our rules", harassment: "harassment", spam: "spam", review: "review", adults_only: "adults only",
};
const ANSWERS: Record<Decision["answer"], string> = {
  done: "Done.",
  not_found: "That is not there any more. Nothing was done.",
  no_living_account: "That account was closed or deleted. Nothing was done.",
  already: "Already so. Nothing was done.",
  banned: "The person was banned at that moment. Nothing was done.",
  bad_end: "That end is not possible. Nothing was done.",
  call_ending: "A call of this person is just being ended. Nothing was done. Try again in a few seconds. "
    + "The server must be running for it.",
  changed: "It changed meanwhile. Nothing was done.",
  busy: "Busy. Nothing was done. Try again.",
  not_stored: "It did not work. Nothing was done.",
  unsure: "It is not known whether it was done.",
};
const NOTHING = ["Nothing was done."];
const ANSWER_KEPT: Partial<Record<Decision["answer"], string[]>> = {
  not_found: NOTHING,
  no_living_account: NOTHING,
  already: NOTHING,
  banned: NOTHING,
  bad_end: NOTHING,
  call_ending: NOTHING,
};

// What the person reads in the app, quoted from apps/mobile/src/viewmodel/suspendedTexts.ts (T-053 K3d2 / 479).
export const PERSON_READS: Record<"suspend" | "ban", Partial<Record<AccountStatusReason, string>>> = {
  suspend: {
    rules: "Your account is suspended. Reason: our rules were broken.",
    harassment: "Your account is suspended. Reason: insults or harassment.",
    spam: "Your account is suspended. Reason: advertising or unwanted messages.",
    review: "Your account is suspended while we look into something.",
    adults_only: "Your account is suspended. Yaarian is for adults only.",
  },
  ban: {
    rules: "Your account can no longer be used, because it broke our rules.",
    harassment: "Your account can no longer be used, because it broke our rules.",
    spam: "Your account can no longer be used, because it broke our rules.",
    adults_only: "Your account can no longer be used. Yaarian is for adults only.",
  },
};

// For a grave case the only word is "our rules": a word used for grave cases alone would be a warning (account-status.ts).
// `review` is offered for a suspension only (F-T-053-479).
function offered(category: string, adultsOnly: boolean, word: "suspend" | "ban"): AccountStatusReason[] {
  if (!GRAVE.includes(category)) return word === "suspend" ? ["rules", "harassment", "spam", "review"] : ["rules", "harassment", "spam"];
  return category === "minor_safety" && adultsOnly ? ["rules", "adults_only"] : ["rules"];
}

async function chooseReason({ terminal, adultsOnly }: Deciding, category: string, word: "suspend" | "ban"):
  Promise<AccountStatusReason | undefined> {
  const reasons = offered(category, adultsOnly, word);
  if (reasons.length === 1) return reasons[0];
  terminal.print(reasons.flatMap((reason, i) => [`${i + 1} ${REASONS[reason]}`,
    `   The person reads: ${PERSON_READS[word][reason]}`]));
  const choice = await terminal.ask("Reason: (Enter: 1) ", true);
  return reasons[Number(choice || "1") - 1];
}

const typed = async ({ terminal }: Deciding, lines: string[], word: string) => {
  if (tooNarrow(terminal.width())) {
    terminal.print([TOO_NARROW]);
    return false;
  }
  terminal.print(["", ...lines]);
  const answer = await terminal.ask(`Type ${word} to do it, or anything else to go back: `, true);
  // Check width again after the word arrives (F-T-053-465).
  if (tooNarrow(terminal.width())) {
    terminal.print([TOO_NARROW]);
    return false;
  }
  return answer === word;
};

const nameOf = (deciding: Deciding, handle: Theirs | null) => handle
  ? framed(handle, Math.max(deciding.terminal.width(), MIN_WIDTH)) : ["(a person with no account)"];

type About = { accountId: string; lostPhone?: true } | { bioOf: string; seenBio: string }
  | { reportId: string; told: "preserved" | "closed" };

// Said after `unsure` or `changed`: what is true now (F-T-053-548: name reason/end and both report facts).
async function stateLine({ pool, reader }: Deciding, about: About, { retryHint = false } = {}): Promise<string> {
  const hint = retryHint ? " Look again in a minute." : "";
  if ("accountId" in about) {
    const now = await accountStateNow(pool, reader, about.accountId);
    if (now.answer !== "shown") return `What was true then could not be read. Look again before doing anything.${hint}`;
    if ("gone" in now.view) return `Right after that, it was not there any more.${hint}`;
    const detail = [
      ...now.view.reason ? [`Reason: ${said(now.view.reason)}.`] : [],
      ...now.view.until ? [`Until: ${now.view.until.toISOString().slice(0, 16).replace("T", " ")} UTC.`] : [],
    ];
    return `Right after that, the person was ${now.view.status}.${detail.length ? ` ${detail.join(" ")}` : ""}${hint}`;
  }
  if ("bioOf" in about) {
    const fresh = await readAccountConfirm(pool, reader, about.bioOf);
    if (fresh.answer !== "shown") return `What was true then could not be read. Look again before doing anything.${hint}`;
    if (fresh.view.deletedByPerson || fresh.view.status === "closed") {
      return `That account was closed or deleted.${hint}`;
    }
    const state = fresh.view.bio === "" ? "was empty" : fresh.view.bio === about.seenBio ? "had the same text" : "had other text";
    return `Right after that, the bio ${state}.${hint}`;
  }
  const now = await stateNow(pool, reader, { reportId: about.reportId });
  if (now.answer !== "shown") return `What was true then could not be read. Look again before doing anything.${hint}`;
  const { view } = now;
  if ("gone" in view) return `Right after that, it was not there any more.${hint}`;
  if ("bioEmpty" in view) return `Right after that, the bio ${view.bioEmpty ? "was empty" : "had other text"}.${hint}`;
  if ("status" in view) return `Right after that, the person was ${view.status}.${hint}`;
  const told = "reportId" in about ? about.told : "closed";
  const first = told === "preserved"
    ? `Right after that, the report was ${view.preserved ? "preserved" : "not preserved"}.`
    : `Right after that, the report was ${view.closed ? "closed" : "not closed"}.`;
  const second = told === "preserved"
    ? `It was ${view.closed ? "closed" : "not closed"}.`
    : `It was ${view.preserved ? "preserved" : "not preserved"}.`;
  return `${first} ${second}${hint}`;
}

export async function track<T extends { answer: string }>(deciding: Deciding, doneWord: string, run: () => Promise<T>): Promise<T> {
  deciding.onDecision?.("running");
  try {
    const result = await run();
    deciding.onDecision?.(result.answer === doneWord ? "done" : result.answer === "unsure" ? "not_known" : "not_done");
    return result;
  } catch (error) {
    deciding.onDecision?.("not_known");
    throw error;
  }
}

export async function uncertainOutcomeParts(deciding: Deciding, about: About): Promise<DecisionOutcome> {
  const isLost = "accountId" in about && about.lostPhone;
  const heading = `${isLost ? "It is not known whether it was closed." : ANSWERS.unsure} Look again in a minute.`;
  const kept = isLost
    ? [heading, "No code was made. Look the handle up again in Somebody lost their phone."]
    : [heading];
  return outcomeOf([...kept, await stateLine(deciding, about)], kept);
}

export async function uncertainOutcome(deciding: Deciding, about: About): Promise<string[]> {
  return flattenOutcome(await uncertainOutcomeParts(deciding, about));
}

async function answeredParts(deciding: Deciding, about: About, decision: Decision): Promise<DecisionOutcome> {
  if (decision.answer === "unsure") return uncertainOutcomeParts(deciding, about);
  const lines = [ANSWERS[decision.answer]];
  if (decision.answer === "done" && decision.successor !== undefined) lines.push("The decision is about the newer account of the person.");
  if (decision.answer === "changed") return outcomeOf([...lines, await stateLine(deciding, about)], lines);
  return outcomeOf(lines, ANSWER_KEPT[decision.answer] ?? lines);
}

const CLOSINGS: Record<Exclude<Closing["answer"], "unsure">, string> = {
  closed: "Closed.",
  not_found: ANSWERS.not_found,
  already_closed: "The report is closed already. Nothing was done.",
  not_opened: "The report has not been opened. Nothing was done.",
  bad_outcome: "That is not a result. Nothing was done.",
  bad_note: "That sentence cannot be stored. Nothing was done.",
  changed: ANSWERS.changed,
  busy: ANSWERS.busy,
  not_stored: ANSWERS.not_stored,
};
const CLOSING_KEPT: Partial<Record<Exclude<Closing["answer"], "unsure">, string[]>> = {
  not_found: NOTHING,
  already_closed: NOTHING,
  not_opened: NOTHING,
};
const said = (word: string) => word.replaceAll("_", " ");

async function freshReport(deciding: Deciding, reportId: string) {
  const fresh = await readReportConfirm(deciding.pool, deciding.reader, reportId);
  if (fresh.answer === "not_found") return { error: [ANSWERS.not_found], kept: NOTHING };
  if (fresh.answer !== "shown") return { error: [ANSWERS[fresh.answer === "busy" ? "busy" : "not_stored"]] };
  return { fresh: fresh.view };
}

function expectedOf(fresh: { accountId: string; status: string; reason: string | null; until: Date | null;
  deletedByPerson: boolean; barLogN: string | null }): ExpectedAccount {
  return {
    accountId: fresh.accountId, status: fresh.status as ExpectedAccount["status"],
    reason: fresh.reason, until: fresh.until, deletedByPerson: fresh.deletedByPerson,
    barLogN: fresh.barLogN,
  };
}

async function closeFromOutcome(deciding: Deciding, view: ReportView): Promise<DecisionOutcome> {
  deciding.onDecision?.("idle");
  const { terminal } = deciding;
  const list = REPORT_OUTCOMES.map((outcome, i) => `${i + 1} ${said(outcome)}`).join("   ");
  const outcome = REPORT_OUTCOMES[Number(await terminal.ask(`Result: ${list} `)) - 1];
  if (!outcome) return outcomeOf(NOTHING);
  const note = (await terminal.ask("One sentence on why: ")).trim();
  // A sign that is not seen would be stored unseen, and a zero sign not at all.
  const visible = framed({ unframed: note }, 80)[0] !== "(no text)";
  if (note === "" || !visible || /\p{Cc}/u.test(note) || [...note].length > NOTE_MAX) {
    return outcomeOf([`Write one sentence of at most ${NOTE_MAX} characters, without control signs.`, ...NOTHING]);
  }
  // Compare against the rendered view's flags before asking; never adopt changed flags silently (F-T-053-571).
  const rendered: ExpectedReport = { preserved: view.preserved, closed: view.result !== null };
  const checked = await freshReport(deciding, view.reportId);
  if ("error" in checked) return outcomeOf(checked.error, checked.kept);
  if (checked.fresh.closed !== rendered.closed || checked.fresh.preserved !== rendered.preserved) {
    return outcomeOf([CLOSINGS.changed,
      `When it was read, the report was ${checked.fresh.preserved ? "preserved" : "not preserved"} and `
        + `${checked.fresh.closed ? "closed" : "not closed"}.`], [CLOSINGS.changed]);
  }
  const sure = await typed(deciding, ["Close this report. It leaves the list of open reports. This command cannot open it again.",
    "It is deleted when its time is over unless it is preserved.", `Result: ${said(outcome)}.`, "Sentence:",
    ...nameOf(deciding, { unframed: note })], "close");
  if (!sure) return outcomeOf(NOTHING);
  const { answer } = await track(deciding, "closed", () =>
    deciding.act.close(view.reportId, outcome, note, rendered));
  if (answer === "unsure") return uncertainOutcomeParts(deciding, { reportId: view.reportId, told: "closed" });
  if (answer === "changed") return outcomeOf([CLOSINGS.changed, await stateLine(deciding, { reportId: view.reportId, told: "closed" })], [CLOSINGS.changed]);
  return outcomeOf([CLOSINGS[answer]], CLOSING_KEPT[answer]);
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
type Word = "preserve" | "suspend" | "ban" | "close" | "empty";

export function reportChoices(view: ReportView): { letter: string; word: Word }[] {
  const { handle, status } = view.reported;
  return [
    ...view.preserved ? [] : [{ letter: "p", word: "preserve" as const }],
    ...handle && status === "active" ? [{ letter: "s", word: "suspend" as const }] : [],
    ...handle && status !== "banned" ? [{ letter: "x", word: "ban" as const }] : [],
    ...view.reported.bio ? [{ letter: "e", word: "empty" as const }] : [],
    ...view.result ? [] : [{ letter: "c", word: "close" as const }],
  ];
}

async function preserveFromOutcome(deciding: Deciding, view: ReportView): Promise<DecisionOutcome> {
  deciding.onDecision?.("idle");
  // Compare against the rendered view's flags before asking; never adopt changed flags silently (F-T-053-571).
  const rendered: ExpectedReport = { preserved: view.preserved, closed: view.result !== null };
  const checked = await freshReport(deciding, view.reportId);
  if ("error" in checked) return outcomeOf(checked.error, checked.kept);
  if (checked.fresh.closed !== rendered.closed || checked.fresh.preserved !== rendered.preserved) {
    return outcomeOf([ANSWERS.changed,
      `When it was read, the report was ${checked.fresh.preserved ? "preserved" : "not preserved"} and `
        + `${checked.fresh.closed ? "closed" : "not closed"}.`], [ANSWERS.changed]);
  }
  const sure = await typed(deciding, ["Preserve this report. It is kept at least 365 days and is not deleted on its own.",
    "This cannot be undone."], "preserve");
  if (!sure) return outcomeOf(NOTHING);
  const result = await track(deciding, "done", () =>
    deciding.act.preserve(view.reportId, rendered));
  return answeredParts(deciding, { reportId: view.reportId, told: "preserved" }, result);
}

// Read standing + erasure + bio together before repeating the bio, and bind emptyBio to the shown account id
// (F-T-055-181, 182, 172, 550).
async function emptyFromOutcome(deciding: Deciding, view: ReportView): Promise<DecisionOutcome> {
  deciding.onDecision?.("idle");
  const { accountId, bio } = view.reported;
  if (!bio) return outcomeOf(NOTHING);
  const current = await readAccountConfirm(deciding.pool, deciding.reader, accountId);
  if (current.answer !== "shown") return outcomeOf([ANSWERS[current.answer === "busy" ? "busy" : "not_stored"]]);
  const fresh = current.view;
  if (fresh.status === "closed" || fresh.deletedByPerson) return outcomeOf([ANSWERS.no_living_account], NOTHING);
  if (fresh.bio !== bio.unframed) {
    return outcomeOf([ANSWERS.changed, `When it was read, the bio ${fresh.bio === "" ? "was empty" : "had other text"}.`], [ANSWERS.changed]);
  }
  const sure = await typed(deciding, [
    "Empty the bio of this person. It is not brought back. The person can write a new one.",
    "A copy kept with a report stays with the report.",
    ...fresh.newerAccount ? ["This is a newer account of the same phone."] : [],
    "About:", ...nameOf(deciding, fresh.handle),
    "The bio that is emptied:", ...nameOf(deciding, { unframed: fresh.bio }),
  ], "empty");
  if (!sure) return outcomeOf(NOTHING);
  const result = await track(deciding, "done", () => deciding.act.emptyBio(accountId, fresh.bio, fresh.accountId));
  return answeredParts(deciding, { bioOf: fresh.accountId, seenBio: fresh.bio }, result);
}

export async function decideOnReportOutcome(deciding: Deciding, view: ReportView, word: Word): Promise<DecisionOutcome> {
  if (word === "empty") return emptyFromOutcome(deciding, view);
  if (word === "preserve") return preserveFromOutcome(deciding, view);
  if (word === "close") return closeFromOutcome(deciding, view);
  deciding.onDecision?.("idle");
  const reason = await chooseReason(deciding, view.category, word);
  if (!reason) return outcomeOf(NOTHING);
  const { accountId } = view.reported;
  const current = await readAccountConfirm(deciding.pool, deciding.reader, accountId);
  if (current.answer !== "shown") return outcomeOf([ANSWERS[current.answer === "busy" ? "busy" : "not_stored"]]);
  const fresh = current.view;
  if (fresh.status === "closed") return outcomeOf([ANSWERS.no_living_account], NOTHING);
  const lines = [
    ...BARS[word], ...BOTH,
    ...fresh.newerAccount ? ["This is a newer account of the same phone."] : [],
    ...fresh.deletedByPerson ? ["The person has deleted this account."] : [],
    ...PERSON_READS[word][reason] ? [`The person reads: ${PERSON_READS[word][reason]}`] : [],
    "About:", ...nameOf(deciding, fresh.handle),
    `The person is ${fresh.status} now.`,
    ...fresh.reason ? [`Current reason: ${said(fresh.reason)}.`] : [],
    ...fresh.until ? [`Current end: ${fresh.until.toISOString().slice(0, 16).replace("T", " ")} UTC.`] : [],
    `Reason: ${REASONS[reason]}.`,
  ];
  const sure = await typed(deciding, lines, word);
  if (!sure) return outcomeOf(NOTHING);
  const result = await track(deciding, "done", () => deciding.act[word](accountId, reason, expectedOf(fresh)));
  return answeredParts(deciding, { accountId: fresh.accountId }, result);
}

export async function decideOnReport(deciding: Deciding, view: ReportView, word: Word): Promise<string[]> {
  return flattenOutcome(await decideOnReportOutcome(deciding, view, word));
}

export async function liftFromOutcome(deciding: Deciding, line: InForce["list"][number]): Promise<DecisionOutcome> {
  deciding.onDecision?.("idle");
  const current = await readAccountConfirm(deciding.pool, deciding.reader, line.accountId);
  if (current.answer !== "shown") return outcomeOf([ANSWERS[current.answer === "busy" ? "busy" : "not_stored"]]);
  const fresh = current.view;
  if (fresh.status === "closed") return outcomeOf([ANSWERS.no_living_account], NOTHING);
  const blocked = fresh.reporterBlocked === null ? "not known" : fresh.reporterBlocked ? "yes" : "no";
  const sure = await typed(deciding, [
    fresh.deletedByPerson ? "The person has deleted this account. Lifting closes it for good."
      : "Lift. The account can be used again.",
    ...fresh.deletedByPerson ? ["Nothing that ended comes back."]
      : ["Friends see this person again and can write to them. Ended calls and requests do not come back."],
    ...fresh.newerAccount ? ["This is a newer account of the same phone."] : [],
    "About:", ...nameOf(deciding, fresh.handle),
    `The person is ${fresh.status} now.`,
    ...fresh.reason ? [`Current reason: ${said(fresh.reason)}.`] : [],
    ...fresh.until ? [`Current end: ${fresh.until.toISOString().slice(0, 16).replace("T", " ")} UTC.`] : [],
    `A reporter has blocked this person: ${blocked}.`], "lift");
  if (!sure) return outcomeOf(NOTHING);
  const result = await track(deciding, "done", () => deciding.act.lift(line.accountId, expectedOf(fresh)));
  return answeredParts(deciding, { accountId: fresh.accountId }, result);
}

export async function liftFrom(deciding: Deciding, line: InForce["list"][number]): Promise<string[]> {
  return flattenOutcome(await liftFromOutcome(deciding, line));
}
