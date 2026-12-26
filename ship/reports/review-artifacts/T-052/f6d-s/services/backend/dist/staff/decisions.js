import { transactWithin } from "../budget.js";
import { Delivery } from "../delivery.js";
import { HttpError } from "../http.js";
import { framed, MIN_WIDTH } from "./clean-text.js";
import { TOO_NARROW } from "./screens.js";
import { ban, DECISION_BUDGET_MS, emptyBio, lift, preserve, suspend } from "./decide.js";
import { readAccountConfirm, readReportConfirm, stateNow } from "./read.js";
import { closeReport, REPORT_OUTCOMES } from "./store.js";
// As migration 037 has it, counted in characters.
const NOTE_MAX = 500;
// A closing as one transaction, with decide.ts's rule for an outcome that nothing says: only what wrote can be `unsure`.
async function close(pool, staff, reportId, outcome, note, expected) {
    let wrote = false;
    try {
        return await transactWithin(pool, DECISION_BUDGET_MS, async (db) => {
            const answer = await closeReport(db, staff, reportId, outcome, note, expected);
            wrote = answer === "closed";
            return { answer };
        });
    }
    catch (error) {
        if (wrote)
            return { answer: "unsure" };
        return { answer: error instanceof HttpError && error.status === 503 ? "busy" : "not_stored" };
    }
}
export function decisionsOn(pool, staff) {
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
        emptyBio: (id, seen) => emptyBio(services, staff, id, seen),
    };
}
const GRAVE = ["minor_safety", "threats_or_violence", "self_harm"];
const REASONS = {
    rules: "our rules", harassment: "harassment", spam: "spam", review: "review", adults_only: "adults only",
};
const ANSWERS = {
    done: "Done.",
    not_found: "That is not there any more. Nothing was done.",
    no_living_account: "The person no longer has an account. Nothing was done.",
    already: "Already so. Nothing was done.",
    banned: "The person is banned. Nothing was done.",
    bad_end: "That end is not possible. Nothing was done.",
    call_ending: "A call of this person is just being ended. Nothing was done. Try again in a few seconds. "
        + "The server must be running for it.",
    changed: "It changed meanwhile. Nothing was done.",
    busy: "Busy. Nothing was done. Try again.",
    not_stored: "It did not work. Nothing was done.",
    unsure: "It is not known whether it was done.",
};
const NOTHING = ["Nothing was done."];
// What the person reads in the app, quoted from apps/mobile/src/viewmodel/suspendedTexts.ts (T-053 K3d2 / 479).
export const PERSON_READS = {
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
function offered(category, adultsOnly, word) {
    if (!GRAVE.includes(category))
        return word === "suspend" ? ["rules", "harassment", "spam", "review"] : ["rules", "harassment", "spam"];
    return category === "minor_safety" && adultsOnly ? ["rules", "adults_only"] : ["rules"];
}
async function chooseReason({ terminal, adultsOnly }, category, word) {
    const reasons = offered(category, adultsOnly, word);
    if (reasons.length === 1)
        return reasons[0];
    terminal.print(reasons.flatMap((reason, i) => [`${i + 1} ${REASONS[reason]}`,
        `   The person reads: ${PERSON_READS[word][reason]}`]));
    const choice = await terminal.ask("Reason: (Enter: 1) ");
    return reasons[Number(choice || "1") - 1];
}
const typed = async ({ terminal }, lines, word) => {
    if (terminal.width() < MIN_WIDTH) {
        terminal.print([TOO_NARROW]);
        return false;
    }
    terminal.print(["", ...lines]);
    return await terminal.ask(`Type ${word} to do it, or anything else to go back: `) === word;
};
const nameOf = (deciding, handle) => handle
    ? framed(handle, Math.max(deciding.terminal.width(), MIN_WIDTH)) : ["(a person with no account)"];
// Said after `unsure` or `changed`: what is true now.
async function stateLine({ pool, reader }, about, { retryHint = false } = {}) {
    const now = await stateNow(pool, reader, "reportId" in about ? { reportId: about.reportId } : about);
    const hint = retryHint ? " Look again in a minute." : "";
    if (now.answer !== "shown")
        return `What is true now cannot be read. Look again before doing anything.${hint}`;
    const { view } = now;
    if ("gone" in view)
        return `Now it is not there any more.${hint}`;
    if ("status" in view)
        return `Now the person is ${view.status}.${hint}`;
    if ("bioEmpty" in view)
        return `Now the bio ${view.bioEmpty ? "is empty" : "has other text"}.${hint}`;
    const told = "told" in about ? about.told : "preserved";
    return `Now the report is ${view[told] ? "" : "not "}${told}.${hint}`;
}
async function track(deciding, doneWord, run) {
    deciding.onDecision?.("running");
    try {
        const result = await run();
        deciding.onDecision?.(result.answer === doneWord ? "done" : result.answer === "unsure" ? "not_known" : "not_done");
        return result;
    }
    catch (error) {
        deciding.onDecision?.("not_known");
        throw error;
    }
}
async function answered(deciding, about, decision) {
    const lines = [ANSWERS[decision.answer]];
    if (decision.successor !== undefined)
        lines.push("The decision is about the newer account of the person.");
    if (decision.answer === "unsure")
        return [...lines, await stateLine(deciding, about, { retryHint: true })];
    if (decision.answer === "changed")
        return [...lines, await stateLine(deciding, about)];
    return lines;
}
const CLOSINGS = {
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
const said = (word) => word.replaceAll("_", " ");
async function freshReport(deciding, reportId) {
    const fresh = await readReportConfirm(deciding.pool, deciding.reader, reportId);
    if (fresh.answer === "not_found")
        return { error: [ANSWERS.not_found] };
    if (fresh.answer !== "shown")
        return { error: [ANSWERS[fresh.answer === "busy" ? "busy" : "not_stored"]] };
    return { fresh: fresh.view };
}
function expectedOf(fresh) {
    return {
        accountId: fresh.accountId, status: fresh.status,
        reason: fresh.reason, until: fresh.until, deletedByPerson: fresh.deletedByPerson,
        ...fresh.barLogN !== undefined && { barLogN: fresh.barLogN },
    };
}
async function closeFrom(deciding, view) {
    const { terminal } = deciding;
    const list = REPORT_OUTCOMES.map((outcome, i) => `${i + 1} ${said(outcome)}`).join("   ");
    const outcome = REPORT_OUTCOMES[Number(await terminal.ask(`Result: ${list} `)) - 1];
    if (!outcome)
        return NOTHING;
    const note = (await terminal.ask("One sentence on why: ")).trim();
    // A sign that is not seen would be stored unseen, and a zero sign not at all.
    const visible = framed({ unframed: note }, 80)[0] !== "(no text)";
    if (note === "" || !visible || /\p{Cc}/u.test(note) || [...note].length > NOTE_MAX) {
        return [`Write one sentence of at most ${NOTE_MAX} characters, without control signs.`, ...NOTHING];
    }
    const checked = await freshReport(deciding, view.reportId);
    if ("error" in checked)
        return checked.error;
    if (checked.fresh.closed)
        return [CLOSINGS.already_closed];
    const sure = await typed(deciding, ["Close this report. It leaves the list of open reports. This command cannot open it again.",
        "It is deleted when its time is over unless it is preserved.", `Result: ${said(outcome)}.`, "Sentence:",
        ...nameOf(deciding, { unframed: note })], "close");
    if (!sure)
        return NOTHING;
    const { answer } = await track(deciding, "closed", () => deciding.act.close(view.reportId, outcome, note, checked.fresh));
    if (answer === "unsure")
        return [ANSWERS.unsure, await stateLine(deciding, { reportId: view.reportId, told: "closed" }, { retryHint: true })];
    if (answer === "changed")
        return [CLOSINGS.changed, await stateLine(deciding, { reportId: view.reportId, told: "closed" })];
    return [CLOSINGS[answer]];
}
const BARS = {
    suspend: ["Suspend this person until it is lifted. This command cannot end it on a date."],
    ban: ["Ban this person. Only a lift ends a ban."],
};
const BOTH = [
    "To friends, to people with an open request and to somebody in a call it looks like a block, while it lasts.",
    "Open requests end, and a running call ends. Ended calls and requests do not come back.",
];
export function reportChoices(view) {
    const { handle, status } = view.reported;
    return [
        ...view.preserved ? [] : [{ letter: "p", word: "preserve" }],
        ...handle && status === "active" ? [{ letter: "s", word: "suspend" }] : [],
        ...handle && status !== "banned" ? [{ letter: "x", word: "ban" }] : [],
        ...view.reported.bio ? [{ letter: "e", word: "empty" }] : [],
        ...view.result ? [] : [{ letter: "c", word: "close" }],
    ];
}
async function preserveFrom(deciding, view) {
    deciding.onDecision?.("idle");
    const checked = await freshReport(deciding, view.reportId);
    if ("error" in checked)
        return checked.error;
    if (checked.fresh.preserved)
        return [ANSWERS.already];
    const sure = await typed(deciding, ["Preserve this report. It is kept at least 365 days and is not deleted on its own.",
        "This cannot be undone."], "preserve");
    if (!sure)
        return NOTHING;
    const result = await track(deciding, "done", () => deciding.act.preserve(view.reportId, { preserved: checked.fresh.preserved, closed: checked.fresh.closed }));
    return answered(deciding, { reportId: view.reportId, told: "preserved" }, result);
}
// No read before the question: the text shown is the one on the report's screen, and the decision compares with it.
async function emptyFrom(deciding, view) {
    const { accountId, handle, bio, newerAccount } = view.reported;
    if (!bio)
        return NOTHING;
    const sure = await typed(deciding, [
        "Empty the bio of this person. It is not brought back. The person can write a new one.",
        "A copy kept with a report stays with the report.",
        ...newerAccount ? ["This is a newer account of the same phone."] : [],
        "About:", ...nameOf(deciding, handle),
        "The bio that is emptied:", ...nameOf(deciding, bio),
    ], "empty");
    if (!sure)
        return NOTHING;
    const result = await track(deciding, "done", () => deciding.act.emptyBio(accountId, bio.unframed));
    return answered(deciding, { bioOf: accountId }, result);
}
export async function decideOnReport(deciding, view, word) {
    if (word === "empty")
        return emptyFrom(deciding, view);
    if (word === "preserve")
        return preserveFrom(deciding, view);
    if (word === "close")
        return closeFrom(deciding, view);
    deciding.onDecision?.("idle");
    const reason = await chooseReason(deciding, view.category, word);
    if (!reason)
        return NOTHING;
    const { accountId } = view.reported;
    const current = await readAccountConfirm(deciding.pool, deciding.reader, accountId);
    if (current.answer !== "shown")
        return [ANSWERS[current.answer === "busy" ? "busy" : "not_stored"]];
    const fresh = current.view;
    if (fresh.status === "closed")
        return [ANSWERS.no_living_account];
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
    if (!sure)
        return NOTHING;
    const result = await track(deciding, "done", () => deciding.act[word](accountId, reason, expectedOf(fresh)));
    return answered(deciding, { accountId: fresh.accountId }, result);
}
export async function liftFrom(deciding, line) {
    deciding.onDecision?.("idle");
    const current = await readAccountConfirm(deciding.pool, deciding.reader, line.accountId);
    if (current.answer !== "shown")
        return [ANSWERS[current.answer === "busy" ? "busy" : "not_stored"]];
    const fresh = current.view;
    if (fresh.status === "closed")
        return [ANSWERS.no_living_account];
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
        `A reporter has blocked this person: ${blocked}.`
    ], "lift");
    if (!sure)
        return NOTHING;
    const result = await track(deciding, "done", () => deciding.act.lift(line.accountId, expectedOf(fresh)));
    return answered(deciding, { accountId: fresh.accountId }, result);
}
