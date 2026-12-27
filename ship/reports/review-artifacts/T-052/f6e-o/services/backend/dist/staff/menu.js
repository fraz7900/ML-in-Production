// T-053 K3b: the menu. It reads; what changes something is in decisions.ts (a test holds that nothing else reaches it).
import { MIN_WIDTH } from "./clean-text.js";
import { decideOnReport, liftFrom, reportChoices } from "./decisions.js";
import { inForce, listReports, PAGE_SIZE } from "./read.js";
import { declineReport, readReport } from "./report.js";
import { inForceScreen, listScreen, reportScreen } from "./screens.js";
const WORDS = {
    busy: "Busy. Try again.",
    not_shown: "It could not be read. Nothing is shown.",
    reader_gone: "Your account is gone. Nothing could be read. Start the command again.",
    not_found: "That report is not there any more.",
    about_you: "That report is about you. It cannot be read here.",
    not_asked: "Not read.",
};
export async function runMenu(session) {
    const { terminal, reader } = session;
    let notice = "";
    for (;;) {
        terminal.clear();
        terminal.print([
            ...reader.account === undefined
                ? ["Protection off: STAFF_ACCOUNT is not set, so reports about you are not hidden."] : [],
            ...notice ? [notice] : [],
            "1 open reports   2 in force now   q leave",
        ]);
        const choice = await terminal.ask("> ");
        notice = "";
        if (choice === "q")
            return;
        if (choice === "1")
            notice = await reports(session);
        if (choice === "2")
            notice = await bars(session);
    }
}
// Clamp to the last existing page when the current page vanishes (T-053 K3e / 559).
function clampPage(page, total) {
    const last = Math.max(0, Math.ceil(total / PAGE_SIZE) - 1);
    return Math.min(page, last);
}
// Each returns what the main menu is to say.
async function reports(session) {
    const { terminal, pool, reader } = session;
    let page = 0;
    let notice = "";
    for (;;) {
        let answer = await listReports(pool, reader, page);
        if (answer.answer !== "shown")
            return [...notice ? [notice] : [], WORDS[answer.answer]].join(" ");
        const clamped = clampPage(page, answer.view.lines);
        if (clamped !== page) {
            page = clamped;
            answer = await listReports(pool, reader, page);
            if (answer.answer !== "shown")
                return [...notice ? [notice] : [], WORDS[answer.answer]].join(" ");
        }
        terminal.clear();
        terminal.print([...notice ? [notice] : [], ...listScreen(answer.view, session.retentionDays)]);
        const choice = await terminal.ask("Number to open, n next, p previous, b back: ");
        notice = "";
        if (choice === "b")
            return "";
        if (choice === "n" && (page + 1) * PAGE_SIZE < answer.view.lines)
            page += 1;
        if (choice === "p" && page > 0)
            page -= 1;
        const line = answer.view.list[Number(choice) - 1];
        if (line)
            notice = await report(session, line.reportId);
    }
}
async function openWithQuestion(session, id) {
    const { terminal, pool, reader } = session;
    const first = await readReport(pool, reader, id);
    if (first.answer !== "you_know_them")
        return { answer: first };
    if (await terminal.ask("You know one of these two people. Read it anyway? Type yes: ") !== "yes") {
        const declined = await declineReport(pool, reader, id);
        return { declined: declined.answer === "noted" ? "Not read." : WORDS[declined.answer] };
    }
    return { answer: await readReport(pool, reader, id, { confirmed: true }) };
}
function nextInPair(pair, currentId, seen) {
    const idx = pair.indexOf(currentId);
    if (idx !== -1)
        return pair[(idx + 1) % pair.length];
    const unseen = pair.find((other) => !seen.has(other));
    if (unseen)
        return unseen;
    seen.clear();
    return pair[0];
}
async function report(session, id) {
    const { terminal, pool, reader } = session;
    const opened = await openWithQuestion(session, id);
    if ("declined" in opened)
        return opened.declined;
    let answer = opened.answer;
    let notice = [];
    const seen = new Set([id]);
    // Every screen that follows clears first, and so does leaving.
    for (;;) {
        if (answer.answer !== "shown") {
            const keep = notice[0] === "Done." || notice[0] === "Closed." || notice[0] === "It is not known whether it was done.";
            if (keep)
                return [...notice, "Only the report could not be shown."].join(" ");
            return [...notice, answer.answer === "you_know_them" ? WORDS.not_shown : WORDS[answer.answer]].join(" ");
        }
        const { view } = answer;
        const narrow = terminal.width() < MIN_WIDTH;
        const choices = narrow ? [] : reportChoices(view);
        const others = narrow ? [] : view.samePair.filter((other) => other !== id);
        terminal.clear();
        terminal.print([...reportScreen(view, terminal.width()), ...notice.length ? ["", ...notice] : []]);
        const offered = choices.map((choice) => `${choice.letter} ${choice.word === "empty" ? "empty bio" : choice.word}, `).join("")
            + (others.length > 0 ? `m more reports (${others.length}), ` : "");
        let typed;
        let chosen;
        do {
            typed = await terminal.ask(`${offered}b back: `);
            chosen = choices.find((choice) => choice.letter === typed);
        } while (typed !== "b" && !(typed === "m" && others.length > 0) && !chosen);
        if (typed === "m" && others.length > 0) {
            // Clear the previous report's notice and route the next report through the same question (557, 577).
            notice = [];
            id = nextInPair(view.samePair, id, seen);
            seen.add(id);
            const nextOpened = await openWithQuestion(session, id);
            if ("declined" in nextOpened)
                return nextOpened.declined;
            answer = nextOpened.answer;
            continue;
        }
        if (!chosen)
            return "";
        notice = await decideOnReport(session, view, chosen.word);
        // Read the same open report again without a second open_report log line (T-053 K3d2 / 483).
        answer = await readReport(pool, reader, id, { confirmed: true, logOpen: false });
    }
}
async function bars(session) {
    const { terminal, pool, reader } = session;
    let page = 0;
    let notice = [];
    for (;;) {
        let answer = await inForce(pool, reader, page);
        if (answer.answer !== "shown")
            return [...notice, WORDS[answer.answer]].join(" ");
        const clamped = clampPage(page, answer.view.total);
        if (clamped !== page) {
            page = clamped;
            answer = await inForce(pool, reader, page);
            if (answer.answer !== "shown")
                return [...notice, WORDS[answer.answer]].join(" ");
        }
        terminal.clear();
        terminal.print([...inForceScreen(answer.view, terminal.width()), "Type the number of a line to lift it.",
            ...notice.length ? ["", ...notice] : []]);
        const choice = await terminal.ask("n next, p previous, b back: ");
        notice = [];
        if (choice === "b")
            return "";
        if (choice === "n" && (page + 1) * PAGE_SIZE < answer.view.total)
            page += 1;
        if (choice === "p" && page > 0)
            page -= 1;
        const line = answer.view.list[Number(choice) - 1];
        if (line)
            notice = line.own ? ["That is your own account. No decision about it is made here."]
                : await liftFrom(session, line);
    }
}
