// T-053 K3b: the menu. It reads; what changes something is in decisions.ts (a test holds that nothing else reaches it).
import { framed, MIN_WIDTH } from "./clean-text.js";
import { decideOnReportOutcome, liftFromOutcome, reportChoices, track, uncertainOutcomeParts } from "./decisions.js";
import { checkReader, findByHandle, inForce, listReports, logged, PAGE_SIZE } from "./read.js";
import { declineReport, livePairOf, readReport } from "./report.js";
import { inForceScreen, listScreen, reportScreen, TOO_NARROW, tooNarrow } from "./screens.js";
import { QuestionResized } from "./terminal.js";
const INVITE_DAYS = 14;
const formatCode = (code) => code.replace(/[^A-Za-z0-9]/g, "").replace(/(.{4})(?=.)/g, "$1 ");
const day = (date) => date ? `${date.toISOString().slice(0, 10)} UTC` : "not known";
async function showCodeOnce(state, code, unseen) {
    const { session } = state;
    if (session.isInterrupted?.()) {
        session.onDecision?.(unseen);
        return EMPTY_NOTICE;
    }
    const { terminal } = session;
    terminal.clear();
    terminal.print([
        `Invitation code (valid ${INVITE_DAYS} days):`,
        formatCode(code),
        "Write it down or send it now. It is not shown again.",
    ], { replay: true });
    await terminal.ask("Press Enter when you have written it down: ");
    terminal.clear();
    return rememberOnly(state, unseen === "code_unseen" ? "A code was made."
        : `${unseen === "closed_code_unseen" ? "The old account is closed. " : ""}A linked code was made.`);
}
const INVITE_ERRORS = {
    barred: "That account is suspended or banned. No code was made.",
    still_living: "That person still has a living account. No code was made.",
    not_found: "That account is not there any more. No code was made. Look the handle up again.",
    busy: "Busy. No code was made. Try again.",
    not_stored: "It did not work. No code was made.",
    unsure: "It is not known whether a code was made; nobody can see it. Make a new one.",
    left: "No code was made.",
    changed: "This person has had another account since. No code was made. Look the handle up again.",
};
const INVITE_KEPT = {
    barred: "No code was made.",
    still_living: "No code was made.",
    not_found: "No code was made. Look the handle up again.",
};
const inviteOutcome = (answer, prefix = "") => {
    const full = INVITE_ERRORS[answer];
    const kept = INVITE_KEPT[answer];
    if (!kept)
        return happenedOnly(`${prefix}${full}`);
    const state = full.slice(0, full.indexOf(kept)).trim();
    const lead = prefix.trim();
    return {
        shown: [...lead ? [lead] : [], state, kept],
        kept: [...lead ? [lead] : [], kept],
    };
};
const CLOSED_RETRY = "Look the handle up again in Somebody lost their phone.";
const stillHere = (session) => () => !session.isInterrupted?.();
async function askConfirmedWord(session, lines, word, notice) {
    const { terminal } = session;
    if (tooNarrow(terminal.width()))
        return "narrow";
    if (notice)
        terminal.clear();
    terminal.print([...notice ? [notice] : [], "", ...lines]);
    const typed = await terminal.ask(`Type ${word} to do it, or anything else to go back: `, true);
    if (tooNarrow(terminal.width()))
        return "narrow";
    return typed === word ? "ok" : "cancelled";
}
async function inviteCode(state) {
    const { session } = state;
    session.onDecision?.("idle");
    const { terminal } = session;
    if (tooNarrow(terminal.width()))
        return shownOnly(TOO_NARROW);
    for (;;) {
        const before = (await terminal.ask("Did this person have an account before? (yes/no) ")).toLowerCase();
        if (before === "y" || before === "yes")
            return lostPhone(state);
        if (before === "n" || before === "no")
            break;
    }
    const confirmed = await askConfirmedWord(session, [
        "A plain code brings no blocks along. If they had an account before, go back and answer yes.",
    ], "new", state.sticky);
    if (confirmed === "narrow")
        return shownOnly(TOO_NARROW);
    if (confirmed !== "ok")
        return happenedOnly("Nothing was done.");
    const result = await track(session, "done", () => session.act.invite("nobody", INVITE_DAYS, { stillHere: stillHere(session) }));
    if (result.answer === "left")
        session.onDecision?.("code_not_made");
    if (result.answer !== "done")
        return remember(state, inviteOutcome(result.answer));
    return showCodeOnce(state, result.code, "code_unseen");
}
async function issueLinkedCode(state, accountId, afterClose) {
    const { session } = state;
    if (session.isInterrupted?.()) {
        if (afterClose)
            session.onDecision?.("closed_no_code");
        return rememberOnly(state, afterClose ? `The old account is closed. No code was made. ${CLOSED_RETRY}` : INVITE_ERRORS.left);
    }
    const result = await track(session, "done", () => session.act.invite(accountId, INVITE_DAYS, {
        shownAccountId: accountId, stillHere: stillHere(session),
    }));
    if (result.answer === "done")
        return showCodeOnce(state, result.code, afterClose ? "closed_code_unseen" : "linked_code_unseen");
    if (result.answer === "left" && !afterClose)
        session.onDecision?.("code_not_made");
    if (afterClose && result.answer === "unsure") {
        session.onDecision?.("closed_code_unknown");
        return rememberOnly(state, `The old account is closed. It is not known whether a code was made; nobody can see it. ${CLOSED_RETRY}`);
    }
    if (afterClose && (result.answer === "busy" || result.answer === "not_stored")) {
        session.onDecision?.("closed_no_code");
        return rememberOnly(state, `The old account is closed. No code could be made now. ${CLOSED_RETRY}`);
    }
    if (afterClose) {
        session.onDecision?.(result.answer === "left" ? "closed_no_code"
            : result.answer === "changed" || result.answer === "not_found" ? "closed_code_lookup" : "closed_code_unavailable");
        return remember(state, inviteOutcome(result.answer, "The old account is closed. "));
    }
    return remember(state, inviteOutcome(result.answer));
}
function closedMeanwhile(session, person) {
    session.onDecision?.("already_closed");
    const tail = `Nothing was done. ${CLOSED_RETRY}`;
    if (person.closedByStaff)
        return happenedOnly(`A colleague has closed this account meanwhile. ${tail}`);
    if (person.deletedByPerson)
        return happenedOnly(`The person has deleted this account. ${tail}`);
    return shownKept(`That account is already closed. ${tail}`, tail);
}
const ACCOUNT_GONE = "That account is not there any more. Nothing was done. Look the handle up again.";
const ACCOUNT_GONE_OUTCOME = () => shownKept(ACCOUNT_GONE, "Nothing was done. Look the handle up again.");
async function lostPhone(state) {
    const { session } = state;
    session.onDecision?.("idle");
    const { terminal, pool, reader } = session;
    if (tooNarrow(terminal.width()))
        return shownOnly(TOO_NARROW);
    if (session.invitationRequired === false) {
        return shownKept("INVITATION_REQUIRED is off, so linked codes are not read and blocks would not carry over. Nothing was done.", "Nothing was done.");
    }
    const handle = await terminal.ask("Type the exact handle: ");
    if (!handle)
        return EMPTY_NOTICE;
    const found = await findByHandle(pool, reader, handle);
    if (found.answer === "not_found")
        return shownOnly("No account has that handle.");
    if (found.answer !== "shown")
        return wordOutcome(found.answer);
    const notice = state.sticky;
    state.sticky = "";
    const person = found.view;
    if (person.own)
        return shownKept("That is your own account. No decision about it is made here.", "No decision about it is made here.");
    if (person.status === "suspended")
        return shownOnly("That account is suspended. A lost phone cannot be closed this way.");
    if (person.status === "banned")
        return shownOnly("That account is banned. A lost phone cannot be closed this way.");
    if (person.status === "closed") {
        if (person.newerStatus !== null) {
            return shownOnly(person.newerStatus === "suspended"
                ? "That account is closed, and this person has a newer account that is suspended."
                : person.newerStatus === "banned"
                    ? "That account is closed, and this person has a newer account that is banned."
                    : "That account is closed, and this person already has a newer living account.");
        }
        if (person.hasNewerClosed) {
            return shownOnly("This person has had another account since. No code was made. Look up this person's newest handle instead.");
        }
        const confirmed = await askConfirmedWord(session, [
            "This account is already closed. Make a linked invitation code for it.",
            ...framed(person.handle, Math.max(terminal.width(), MIN_WIDTH)),
            `Account since: ${day(person.createdAt)}.`,
            `Closed: ${day(person.closedAt)}${person.closedByStaff ? " (by us)" : person.deletedByPerson ? " (by the person)" : ""}.`,
            "Only go on if you know this person and they asked you themselves.",
            "Friends and chats do not come back. Blocks and call restrictions carry over with the linked code.",
        ], "code", notice);
        if (confirmed === "narrow")
            return shownOnly(TOO_NARROW);
        return confirmed === "ok" ? issueLinkedCode(state, person.accountId, false) : happenedOnly("Nothing was done.");
    }
    const confirmed = await askConfirmedWord(session, [
        "Close this account because the person lost their phone.",
        ...framed(person.handle, Math.max(terminal.width(), MIN_WIDTH)),
        `Account since: ${day(person.createdAt)}.`,
        `Last used on this phone: about ${day(person.lastSignIn)}.`,
        "Only go on if you know this person and they asked you themselves.",
        "Friends and chats do not come back. Blocks and call restrictions carry over with the linked code.",
    ], "close", notice);
    if (confirmed === "narrow")
        return shownOnly(TOO_NARROW);
    if (confirmed !== "ok")
        return happenedOnly("Nothing was done.");
    // Re-check before closing without writing a second list line (F-T-053-677).
    const again = await findByHandle(pool, reader, handle, { log: false });
    if (again.answer === "not_found")
        return ACCOUNT_GONE_OUTCOME();
    if (again.answer !== "shown")
        return wordOutcome(again.answer);
    if (again.view.accountId !== person.accountId)
        return happenedOnly("That account changed meanwhile. Nothing was done.");
    if (again.view.deletedByPerson || again.view.status === "closed")
        return closedMeanwhile(session, again.view);
    if (again.view.status !== "active")
        return shownKept("That account is suspended or banned. Nothing was done.", "Nothing was done.");
    const closed = await track(session, "done", () => session.act.closeAccount(person.accountId));
    if (closed.answer === "done")
        return issueLinkedCode(state, person.accountId, true);
    if (closed.answer === "unsure") {
        return remember(state, await uncertainOutcomeParts(session, { accountId: person.accountId, lostPhone: true }));
    }
    if (closed.answer === "already") {
        const now = await findByHandle(pool, reader, handle, { log: false });
        return now.answer === "shown" && now.view.accountId === person.accountId ? closedMeanwhile(session, now.view)
            : (() => {
                session.onDecision?.("already_closed");
                const tail = `Nothing was done. ${CLOSED_RETRY}`;
                return shownKept(`That account is already closed. ${tail}`, tail);
            })();
    }
    if (closed.answer === "barred")
        return shownKept("That account is suspended or banned. Nothing was done.", "Nothing was done.");
    if (closed.answer === "not_found")
        return ACCOUNT_GONE_OUTCOME();
    if (closed.answer === "busy")
        return happenedOnly("Busy. Nothing was done. Try again.");
    return happenedOnly("It did not work. Nothing was done.");
}
const WORDS = {
    busy: "Busy. Try again.",
    not_shown: "It could not be read. Nothing is shown.",
    reader_gone: "Your account is gone. Nothing could be read. Start the command again.",
    not_found: "That report is not there any more.",
    about_you: "That report is about you. It cannot be read here.",
    not_asked: "Not read.",
};
const wordOutcome = (word) => word === "not_found" ? shownOnly(WORDS[word])
    : word === "about_you" ? shownKept(WORDS[word], "It cannot be read here.") : happenedOnly(WORDS[word]);
const EMPTY_NOTICE = { shown: [], kept: [] };
const happenedOnly = (text) => text ? { shown: [text], kept: [text] } : EMPTY_NOTICE;
const shownOnly = (text) => ({ shown: text ? [text] : [], kept: [] });
const shownKept = (shown, kept) => ({ shown: shown ? [shown] : [], kept: kept ? [kept] : [] });
const keptNow = (state, notice) => state.sticky
    ? notice.kept.filter((line) => line === WORDS.reader_gone) : notice.kept;
const afterEnter = (state, notice) => ({
    shown: keptNow(state, notice),
    kept: notice.kept,
});
async function refreshMenuNotice(state, notice) {
    const { pool, reader } = state.session;
    if (reader.account !== undefined && notice.kept.includes(WORDS.reader_gone)) {
        const account = reader.account;
        const current = await logged(pool, (db) => checkReader(db, account));
        if (current === "ok") {
            notice = { shown: [], kept: notice.kept.filter((line) => line !== WORDS.reader_gone) };
        }
    }
    return afterEnter(state, notice);
}
function failedRead(state, notice, failure) {
    const lines = [...new Set([...keptNow(state, notice), WORDS[failure]])];
    return { shown: lines, kept: lines };
}
function remember(state, notice) {
    if (state.lastState === "done" || state.lastState === "not_known" || state.lastState.startsWith("closed_")) {
        state.sticky = notice.kept.join(" ");
        return { shown: notice.shown.filter((line) => !notice.kept.includes(line)), kept: notice.kept };
    }
    return notice;
}
const rememberOnly = (state, text) => remember(state, happenedOnly(text));
export async function runMenu(outerSession) {
    const state = {
        session: {
            ...outerSession,
            onDecision: (s) => {
                state.lastState = s;
                if (s === "running")
                    state.sticky = "";
                outerSession.onDecision?.(s);
            },
        },
        lastState: "idle",
        sticky: "",
    };
    const { terminal, reader } = state.session;
    let notice = EMPTY_NOTICE;
    for (;;) {
        terminal.clear();
        const shown = [state.sticky, ...notice.shown].filter(Boolean).join(" ");
        terminal.print([
            ...reader.account === undefined
                ? ["Protection off: STAFF_ACCOUNT is not set, so reports about you are not hidden."] : [],
            ...shown ? [shown] : [],
            "1 open reports   2 in force now   3 Make an invitation code   4 Somebody lost their phone   q leave",
        ], { replay: !shown });
        try {
            const choice = await terminal.ask("> ");
            if (!choice) {
                notice = await refreshMenuNotice(state, notice);
                continue;
            }
            notice = EMPTY_NOTICE;
            if (choice === "q")
                return;
            if (choice === "1")
                notice = await reports(state);
            if (choice === "2")
                notice = await bars(state);
            if (choice === "3")
                notice = await inviteCode(state);
            if (choice === "4")
                notice = await lostPhone(state);
        }
        catch (error) {
            if (!(error instanceof QuestionResized))
                throw error;
            notice = happenedOnly("Nothing was done.");
        }
    }
}
// Clamp to the last existing page when the current page vanishes (T-053 K3e / 559).
function clampPage(page, total) {
    const last = Math.max(0, Math.ceil(total / PAGE_SIZE) - 1);
    return Math.min(page, last);
}
// Each returns what the main menu is to say.
async function reports(state) {
    const { session } = state;
    const { terminal, pool, reader } = session;
    let page = 0;
    let notice = EMPTY_NOTICE;
    for (;;) {
        let answer = await listReports(pool, reader, page);
        if (answer.answer !== "shown")
            return failedRead(state, notice, answer.answer);
        const clamped = clampPage(page, answer.view.lines);
        if (clamped !== page) {
            page = clamped;
            answer = await listReports(pool, reader, page);
            if (answer.answer !== "shown")
                return failedRead(state, notice, answer.answer);
        }
        const header = [state.sticky, ...notice.shown].filter(Boolean).join(" ");
        if (state.sticky && notice.shown.length > 0) {
            notice = { shown: notice.shown, kept: [state.sticky, ...notice.kept] };
        }
        terminal.clear();
        terminal.print([...header ? [header] : [], ...listScreen(answer.view, session.retentionDays)]);
        state.sticky = "";
        const choice = await terminal.ask("Number to open, n next, p previous, b back: ");
        if (!choice) {
            notice = afterEnter(state, notice);
            continue;
        }
        notice = EMPTY_NOTICE;
        if (choice === "b")
            return EMPTY_NOTICE;
        if (choice === "n" && (page + 1) * PAGE_SIZE < answer.view.lines)
            page += 1;
        if (choice === "p" && page > 0)
            page -= 1;
        const line = answer.view.list[Number(choice) - 1];
        if (line)
            notice = await report(state, line.reportId);
    }
}
// What is asked before a report is shown, by the answer of `readReport` that asks for it.
const QUESTIONS = {
    you_know_them: "You know one of these two people. Read it anyway? Type yes: ",
    cannot_tell: "What was between you and these people may be erased, so we can't tell whether you knew them. "
        + "Do you want to open it? Type yes: ",
};
async function openWithQuestion(session, id) {
    const { terminal, pool, reader } = session;
    const first = await readReport(pool, reader, id);
    if (first.answer !== "you_know_them" && first.answer !== "cannot_tell")
        return { answer: first };
    if (await terminal.ask(QUESTIONS[first.answer], true) !== "yes") {
        const declined = await declineReport(pool, reader, id);
        return { declined: declined.answer === "noted" ? "Not read." : WORDS[declined.answer] };
    }
    return { answer: await readReport(pool, reader, id, { confirmed: true }) };
}
function nextInPair(pair, currentId, seen) {
    const idx = pair.indexOf(currentId);
    if (idx !== -1) {
        for (let step = 1; step <= pair.length; step++) {
            const candidate = pair[(idx + step) % pair.length];
            if (!seen.has(candidate))
                return candidate;
        }
        seen.clear();
        seen.add(currentId);
        return pair[(idx + 1) % pair.length];
    }
    const unseen = pair.find((other) => !seen.has(other));
    if (unseen)
        return unseen;
    seen.clear();
    return pair[0];
}
async function report(state, id) {
    const { session } = state;
    const { terminal, pool, reader } = session;
    const opened = await openWithQuestion(session, id);
    if ("declined" in opened)
        return happenedOnly(opened.declined);
    let answer = opened.answer;
    let notice = EMPTY_NOTICE;
    let decision = [];
    let decisionOnThisReport = false;
    const seen = new Set([id]);
    // Every screen that follows clears first, and so does leaving.
    screen: for (;;) {
        if (answer.answer !== "shown") {
            if (decisionOnThisReport) {
                return happenedOnly("Only the report could not be shown.");
            }
            const wordPart = wordOutcome(answer.answer === "you_know_them" || answer.answer === "cannot_tell"
                ? "not_shown" : answer.answer);
            const kept = keptNow(state, notice);
            return { shown: [...new Set([...kept, ...wordPart.shown])], kept: [...new Set([...kept, ...wordPart.kept])] };
        }
        const { view } = answer;
        const narrow = tooNarrow(terminal.width());
        const choices = narrow ? [] : reportChoices(view);
        const others = narrow ? [] : view.samePair.filter((other) => other !== id);
        terminal.clear();
        const shownNotice = [state.sticky, ...notice.shown].filter(Boolean);
        const lines = [...reportScreen(view, terminal.width()), ...shownNotice.length ? ["", ...shownNotice] : []];
        terminal.print(lines);
        state.sticky = "";
        const offered = choices.map((choice) => `${choice.letter} ${choice.word === "empty" ? "empty bio" : choice.word}, `).join("")
            + (others.length > 0 ? `m more reports (${others.length}), ` : "");
        let typed;
        let chosen;
        do {
            typed = await terminal.ask(`${offered}b back: `);
            if (!typed) {
                notice = afterEnter(state, notice);
                decisionOnThisReport = false;
                answer = await readReport(pool, reader, id, { confirmed: true, logOpen: false });
                continue screen;
            }
            chosen = choices.find((choice) => choice.letter === typed);
        } while (typed !== "b" && !(typed === "m" && others.length > 0) && !chosen);
        if (typed === "m" && others.length > 0) {
            // Re-read the live pair (556) and route through the same question (577, 623).
            decisionOnThisReport = false;
            const live = await livePairOf(pool, reader, id);
            let pair = live.answer === "shown" ? live.view : [];
            if (pair.every((other) => other === id)) {
                answer = await readReport(pool, reader, id, { confirmed: true, logOpen: false });
                if (answer.answer !== "shown") {
                    notice = EMPTY_NOTICE;
                    continue;
                }
                pair = answer.view.samePair;
                if (pair.every((other) => other === id)) {
                    notice = { shown: [...decision, "No other open report."], kept: decision };
                    continue;
                }
            }
            const nextId = nextInPair(pair, id, seen);
            seen.add(nextId);
            const nextOpened = await openWithQuestion(session, nextId);
            if ("declined" in nextOpened) {
                // Re-read the current report without a second open_report line (F-T-053-754 / F-T-055-394).
                const kept = [...decision, nextOpened.declined];
                notice = { shown: kept, kept };
                answer = await readReport(pool, reader, id, { confirmed: true, logOpen: false });
                continue;
            }
            notice = EMPTY_NOTICE;
            decision = [];
            id = nextId;
            answer = nextOpened.answer;
            continue;
        }
        if (!chosen)
            return EMPTY_NOTICE;
        const decided = await decideOnReportOutcome(session, view, chosen.word);
        decision = decided.kept;
        notice = remember(state, decided);
        decisionOnThisReport = decided.kept.length > 0 && state.sticky !== "";
        // Read the same open report again without a second open_report log line (T-053 K3d2 / 483).
        answer = await readReport(pool, reader, id, { confirmed: true, logOpen: false });
    }
}
async function bars(state) {
    const { session } = state;
    const { terminal, pool, reader } = session;
    let page = 0;
    let notice = EMPTY_NOTICE;
    for (;;) {
        let answer = await inForce(pool, reader, page);
        if (answer.answer !== "shown")
            return failedRead(state, notice, answer.answer);
        const clamped = clampPage(page, answer.view.total);
        if (clamped !== page) {
            page = clamped;
            answer = await inForce(pool, reader, page);
            if (answer.answer !== "shown")
                return failedRead(state, notice, answer.answer);
        }
        const narrow = tooNarrow(terminal.width());
        terminal.clear();
        const header = [state.sticky, ...notice.shown].filter(Boolean);
        terminal.print([
            ...inForceScreen(answer.view, terminal.width()),
            ...narrow ? [] : ["Type the number of a line to lift it."],
            ...header.length ? ["", ...header] : [],
        ]);
        state.sticky = "";
        const choice = await terminal.ask("n next, p previous, b back: ");
        if (!choice) {
            notice = afterEnter(state, notice);
            continue;
        }
        notice = EMPTY_NOTICE;
        if (choice === "b")
            return EMPTY_NOTICE;
        if (choice === "n" && (page + 1) * PAGE_SIZE < answer.view.total)
            page += 1;
        if (choice === "p" && page > 0)
            page -= 1;
        if (narrow)
            continue;
        const line = answer.view.list[Number(choice) - 1];
        if (line) {
            if (line.own)
                session.onDecision?.("idle");
            notice = remember(state, line.own
                ? shownKept("That is your own account. No decision about it is made here.", "No decision about it is made here.")
                : await liftFromOutcome(session, line));
        }
    }
}
