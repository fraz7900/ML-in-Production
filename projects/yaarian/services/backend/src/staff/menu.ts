// T-053 K3b: the menu. It reads; what changes something is in decisions.ts (a test holds that nothing else reaches it).
import { framed, MIN_WIDTH } from "./clean-text.js";
import { decideOnReport, liftFrom, reportChoices, track, uncertainOutcome, type Deciding, type DecisionProgress } from "./decisions.js";
import { findByHandle, inForce, listReports, PAGE_SIZE, type FoundByHandle } from "./read.js";
import { declineReport, livePairOf, readReport } from "./report.js";
import { inForceScreen, listScreen, reportScreen, TOO_NARROW, tooNarrow } from "./screens.js";
import { QuestionResized } from "./terminal.js";

const INVITE_DAYS = 14;
const formatCode = (code: string) => code.replace(/[^A-Za-z0-9]/g, "").replace(/(.{4})(?=.)/g, "$1 ");
const day = (date: Date | null) => date ? `${date.toISOString().slice(0, 10)} UTC` : "not known";

async function showCodeOnce(state: MenuState, code: string,
  unseen: "code_unseen" | "linked_code_unseen" | "closed_code_unseen"): Promise<string> {
  const { session } = state;
  if (session.isInterrupted?.()) {
    session.onDecision?.(unseen);
    return "";
  }
  const { terminal } = session;
  terminal.clear();
  terminal.print([
    `Invitation code (valid ${INVITE_DAYS} days):`,
    formatCode(code),
    "Write it down or send it now. It is not shown again.",
  ]);
  await terminal.ask("Press Enter when you have written it down: ");
  terminal.clear();
  return remember(state, unseen === "code_unseen" ? "A code was made."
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
const CLOSED_RETRY = "Make one from Somebody lost their phone with the same handle.";
const stillHere = (session: Session) => () => !session.isInterrupted?.();

async function askConfirmedWord(session: Session, lines: string[], word: string): Promise<"ok" | "narrow" | "cancelled"> {
  const { terminal } = session;
  if (tooNarrow(terminal.width())) return "narrow";
  terminal.print(["", ...lines]);
  const typed = await terminal.ask(`Type ${word} to do it, or anything else to go back: `, true);
  if (tooNarrow(terminal.width())) return "narrow";
  return typed === word ? "ok" : "cancelled";
}

async function inviteCode(state: MenuState): Promise<string> {
  const { session } = state;
  session.onDecision?.("idle");
  const { terminal } = session;
  if (tooNarrow(terminal.width())) return TOO_NARROW;
  for (;;) {
    const before = (await terminal.ask("Did this person have an account before? (yes/no) ")).toLowerCase();
    if (before === "y" || before === "yes") return lostPhone(state);
    if (before === "n" || before === "no") break;
  }
  const confirmed = await askConfirmedWord(session, [
    "A plain code brings no blocks along. If they had an account before, go back and answer yes.",
  ], "new");
  if (confirmed === "narrow") return TOO_NARROW;
  if (confirmed !== "ok") return "Nothing was done.";
  const result = await track(session, "done", () => session.act.invite("nobody", INVITE_DAYS, { stillHere: stillHere(session) }));
  if (result.answer === "left") session.onDecision?.("code_not_made");
  if (result.answer !== "done") return remember(state, INVITE_ERRORS[result.answer]);
  return showCodeOnce(state, result.code, "code_unseen");
}

async function issueLinkedCode(state: MenuState, accountId: string, afterClose: boolean): Promise<string> {
  const { session } = state;
  if (session.isInterrupted?.()) {
    if (afterClose) session.onDecision?.("closed_no_code");
    return remember(state, afterClose ? `The old account is closed. No code was made. ${CLOSED_RETRY}` : INVITE_ERRORS.left);
  }
  const result = await track(session, "done", () => session.act.invite(accountId, INVITE_DAYS, {
    shownAccountId: accountId, stillHere: stillHere(session),
  }));
  if (result.answer === "done") return showCodeOnce(state, result.code, afterClose ? "closed_code_unseen" : "linked_code_unseen");
  if (result.answer === "left" && !afterClose) session.onDecision?.("code_not_made");
  if (afterClose && result.answer === "unsure") {
    session.onDecision?.("closed_code_unknown");
    return remember(state, "The old account is closed. It is not known whether a code was made; nobody can see it. "
      + "Make a new one from Somebody lost their phone.");
  }
  if (afterClose && (result.answer === "busy" || result.answer === "not_stored")) {
    session.onDecision?.("closed_no_code");
    return remember(state, "The old account is closed. No code could be made now. You can make a linked code again from Somebody lost their phone.");
  }
  if (afterClose) {
    session.onDecision?.(result.answer === "left" ? "closed_no_code"
      : result.answer === "changed" || result.answer === "not_found" ? "closed_code_lookup" : "closed_code_unavailable");
    return remember(state, `The old account is closed. ${INVITE_ERRORS[result.answer]}`);
  }
  return remember(state, INVITE_ERRORS[result.answer]);
}

function closedMeanwhile(session: Session, person: FoundByHandle): string {
  const closed = person.closedByStaff ? "A colleague has closed this account meanwhile."
    : person.deletedByPerson ? "The person has deleted this account." : "That account is already closed.";
  const canCode = person.status === "closed" && person.newerStatus === null;
  if (canCode) session.onDecision?.("already_closed_code_route");
  const next = canCode ? " Look up the same handle in Somebody lost their phone and type code." : "";
  return `${closed} Nothing was done.${next}`;
}

const ACCOUNT_GONE = "That account is not there any more. Nothing was done. Look the handle up again.";

async function lostPhone(state: MenuState): Promise<string> {
  const { session } = state;
  session.onDecision?.("idle");
  const { terminal, pool, reader } = session;
  if (tooNarrow(terminal.width())) return TOO_NARROW;
  if (session.invitationRequired === false) {
    return "INVITATION_REQUIRED is off, so linked codes are not read and blocks would not carry over. Nothing was done.";
  }
  const handle = await terminal.ask("Type the exact handle: ");
  if (!handle) return "";
  const found = await findByHandle(pool, reader, handle);
  if (found.answer === "not_found") {
    const notice = [state.sticky, "No account has that handle."].filter(Boolean).join(" ");
    state.sticky = "";
    return notice;
  }
  if (found.answer !== "shown") return WORDS[found.answer];
  if (state.sticky) terminal.print([state.sticky]);
  state.sticky = "";
  const person = found.view;
  if (person.own) return "That is your own account. No decision about it is made here.";
  if (person.status === "suspended") return "That account is suspended. A lost phone cannot be closed this way.";
  if (person.status === "banned") return "That account is banned. A lost phone cannot be closed this way.";
  if (person.status === "closed") {
    if (person.newerStatus !== null) {
      return person.newerStatus === "suspended"
        ? "That account is closed, and this person has a newer account that is suspended."
        : person.newerStatus === "banned"
          ? "That account is closed, and this person has a newer account that is banned."
          : "That account is closed, and this person already has a newer living account.";
    }
    const confirmed = await askConfirmedWord(session, [
      "This account is already closed. Make a linked invitation code for it.",
      ...framed(person.handle, Math.max(terminal.width(), MIN_WIDTH)),
      `Account since: ${day(person.createdAt)}.`,
      `Closed: ${day(person.closedAt)}${person.closedByStaff ? " (by us)" : person.deletedByPerson ? " (by the person)" : ""}.`,
      "Only go on if you know this person and they asked you themselves.",
      "Friends and chats do not come back. Blocks and call restrictions carry over with the linked code.",
    ], "code");
    if (confirmed === "narrow") return TOO_NARROW;
    return confirmed === "ok" ? issueLinkedCode(state, person.accountId, false) : "Nothing was done.";
  }
  const confirmed = await askConfirmedWord(session, [
    "Close this account because the person lost their phone.",
    ...framed(person.handle, Math.max(terminal.width(), MIN_WIDTH)),
    `Account since: ${day(person.createdAt)}.`,
    `Last used on this phone: about ${day(person.lastSignIn)}.`,
    "Only go on if you know this person and they asked you themselves.",
    "Friends and chats do not come back. Blocks and call restrictions carry over with the linked code.",
  ], "close");
  if (confirmed === "narrow") return TOO_NARROW;
  if (confirmed !== "ok") return "Nothing was done.";
  // Re-check before closing without writing a second list line (F-T-053-677).
  const again = await findByHandle(pool, reader, handle, { log: false });
  if (again.answer === "not_found") return ACCOUNT_GONE;
  if (again.answer !== "shown") return WORDS[again.answer];
  if (again.view.accountId !== person.accountId) return "That account changed meanwhile. Nothing was done.";
  if (again.view.deletedByPerson || again.view.status === "closed") return closedMeanwhile(session, again.view);
  if (again.view.status !== "active") return "That account is suspended or banned. Nothing was done.";
  const closed = await track(session, "done", () => session.act.closeAccount(person.accountId));
  if (closed.answer === "done") return issueLinkedCode(state, person.accountId, true);
  if (closed.answer === "unsure") {
    return remember(state, (await uncertainOutcome(session, { accountId: person.accountId, lostPhone: true })).join(" "));
  }
  if (closed.answer === "already") {
    const now = await findByHandle(pool, reader, handle, { log: false });
    return now.answer === "shown" && now.view.accountId === person.accountId ? closedMeanwhile(session, now.view)
      : "That account is already closed. Nothing was done. Look the handle up again.";
  }
  if (closed.answer === "barred") return "That account is suspended or banned. Nothing was done.";
  if (closed.answer === "not_found") return ACCOUNT_GONE;
  if (closed.answer === "busy") return "Busy. Nothing was done. Try again.";
  return "It did not work. Nothing was done.";
}

const WORDS = {
  busy: "Busy. Try again.",
  not_shown: "It could not be read. Nothing is shown.",
  reader_gone: "Your account is gone. Nothing could be read. Start the command again.",
  not_found: "That report is not there any more.",
  about_you: "That report is about you. It cannot be read here.",
  not_asked: "Not read.",
};

export interface Session extends Deciding {
  retentionDays: number;
  invitationRequired?: boolean;
  isInterrupted?: () => boolean;
}

// Internal session state so the last known decision outcome survives every failed reading as a value (F-T-053-573).
interface MenuState {
  session: Session;
  lastState: DecisionProgress;
  sticky: string;
}

function remember(state: MenuState, notice: string): string {
  if (state.lastState === "done" || state.lastState === "not_known" || state.lastState.startsWith("closed_")) {
    state.sticky = notice;
    return "";
  }
  return notice;
}

export async function runMenu(outerSession: Session): Promise<void> {
  const state: MenuState = {
    session: {
      ...outerSession,
      onDecision: (s) => {
        state.lastState = s;
        if (s === "running") state.sticky = "";
        outerSession.onDecision?.(s);
      },
    },
    lastState: "idle",
    sticky: "",
  };
  const { terminal, reader } = state.session;
  let notice = "";
  for (;;) {
    terminal.clear();
    const shown = [state.sticky, notice].filter(Boolean).join(" ");
    terminal.print([
      ...reader.account === undefined
        ? ["Protection off: STAFF_ACCOUNT is not set, so reports about you are not hidden."] : [],
      ...shown ? [shown] : [],
      "1 open reports   2 in force now   3 Make an invitation code   4 Somebody lost their phone   q leave",
    ]);
    try {
      const choice = await terminal.ask("> ");
      if (!choice) continue;
      notice = "";
      if (choice === "q") return;
      if (choice === "1") notice = await reports(state);
      if (choice === "2") notice = await bars(state);
      if (choice === "3") notice = await inviteCode(state);
      if (choice === "4") notice = await lostPhone(state);
    } catch (error) {
      if (!(error instanceof QuestionResized)) throw error;
      notice = "Nothing was done.";
    }
  }
}

// Clamp to the last existing page when the current page vanishes (T-053 K3e / 559).
function clampPage(page: number, total: number): number {
  const last = Math.max(0, Math.ceil(total / PAGE_SIZE) - 1);
  return Math.min(page, last);
}

// Each returns what the main menu is to say.
async function reports(state: MenuState): Promise<string> {
  const { session } = state;
  const { terminal, pool, reader } = session;
  let page = 0;
  let notice = "";
  for (;;) {
    let answer = await listReports(pool, reader, page);
    if (answer.answer !== "shown") return [...notice ? [notice] : [], WORDS[answer.answer]].join(" ");
    const clamped = clampPage(page, answer.view.lines);
    if (clamped !== page) {
      page = clamped;
      answer = await listReports(pool, reader, page);
      if (answer.answer !== "shown") return [...notice ? [notice] : [], WORDS[answer.answer]].join(" ");
    }
    const header = [state.sticky, notice].filter(Boolean).join(" ");
    terminal.clear();
    terminal.print([...header ? [header] : [], ...listScreen(answer.view, session.retentionDays)]);
    state.sticky = "";
    const choice = await terminal.ask("Number to open, n next, p previous, b back: ");
    if (!choice) continue;
    notice = "";
    if (choice === "b") return "";
    if (choice === "n" && (page + 1) * PAGE_SIZE < answer.view.lines) page += 1;
    if (choice === "p" && page > 0) page -= 1;
    const line = answer.view.list[Number(choice) - 1];
    if (line) notice = await report(state, line.reportId);
  }
}

async function openWithQuestion(session: Session, id: string) {
  const { terminal, pool, reader } = session;
  const first = await readReport(pool, reader, id);
  if (first.answer !== "you_know_them") return { answer: first };
  if (await terminal.ask("You know one of these two people. Read it anyway? Type yes: ", true) !== "yes") {
    const declined = await declineReport(pool, reader, id);
    return { declined: declined.answer === "noted" ? "Not read." : WORDS[declined.answer] };
  }
  return { answer: await readReport(pool, reader, id, { confirmed: true }) };
}

function nextInPair(pair: string[], currentId: string, seen: Set<string>): string {
  const idx = pair.indexOf(currentId);
  if (idx !== -1) {
    for (let step = 1; step <= pair.length; step++) {
      const candidate = pair[(idx + step) % pair.length]!;
      if (!seen.has(candidate)) return candidate;
    }
    seen.clear();
    return pair[(idx + 1) % pair.length]!;
  }
  const unseen = pair.find((other) => !seen.has(other));
  if (unseen) return unseen;
  seen.clear();
  return pair[0]!;
}

async function report(state: MenuState, id: string): Promise<string> {
  const { session } = state;
  const { terminal, pool, reader } = session;
  const opened = await openWithQuestion(session, id);
  if ("declined" in opened) return opened.declined;
  let answer = opened.answer;
  let notice: string[] = [];
  let decisionOnThisReport = false;
  const seen = new Set<string>([id]);
  // Every screen that follows clears first, and so does leaving.
  screen: for (;;) {
    if (answer.answer !== "shown") {
      if (decisionOnThisReport) {
        return "Only the report could not be shown.";
      }
      return [...notice, answer.answer === "you_know_them" ? WORDS.not_shown : WORDS[answer.answer]].join(" ");
    }
    const { view } = answer;
    const narrow = tooNarrow(terminal.width());
    const choices = narrow ? [] : reportChoices(view);
    const others = narrow ? [] : view.samePair.filter((other) => other !== id);
    terminal.clear();
    const lines = [...reportScreen(view, terminal.width()), ...notice.length ? ["", ...notice] : []];
    terminal.print(lines);
    state.sticky = "";
    const offered = choices.map((choice) => `${choice.letter} ${choice.word === "empty" ? "empty bio" : choice.word}, `).join("")
      + (others.length > 0 ? `m more reports (${others.length}), ` : "");
    let typed: string;
    let chosen;
    do {
      typed = await terminal.ask(`${offered}b back: `);
      if (!typed) {
        decisionOnThisReport = false;
        answer = await readReport(pool, reader, id, { confirmed: true, logOpen: false });
        continue screen;
      }
      chosen = choices.find((choice) => choice.letter === typed);
    } while (typed !== "b" && !(typed === "m" && others.length > 0) && !chosen);
    if (typed === "m" && others.length > 0) {
      // Clear the previous report's notice, re-read the live pair (556), and route through the same question (577, 623).
      notice = [];
      decisionOnThisReport = false;
      const live = await livePairOf(pool, reader, id);
      const pair = live.answer === "shown" && live.view.length > 0 ? live.view : view.samePair;
      const nextId = nextInPair(pair, id, seen);
      seen.add(nextId);
      const nextOpened = await openWithQuestion(session, nextId);
      if ("declined" in nextOpened) {
        // Stay on the current report so m advances past the declined one (F-T-053-623).
        notice = [nextOpened.declined];
        continue;
      }
      id = nextId;
      answer = nextOpened.answer;
      continue;
    }
    if (!chosen) return "";
    notice = await decideOnReport(session, view, chosen.word);
    decisionOnThisReport = remember(state, notice.join(" ")) === "" && notice.length > 0;
    // Read the same open report again without a second open_report log line (T-053 K3d2 / 483).
    answer = await readReport(pool, reader, id, { confirmed: true, logOpen: false });
  }
}

async function bars(state: MenuState): Promise<string> {
  const { session } = state;
  const { terminal, pool, reader } = session;
  let page = 0;
  let notice: string[] = [];
  for (;;) {
    let answer = await inForce(pool, reader, page);
    if (answer.answer !== "shown") return [...notice, WORDS[answer.answer]].join(" ");
    const clamped = clampPage(page, answer.view.total);
    if (clamped !== page) {
      page = clamped;
      answer = await inForce(pool, reader, page);
      if (answer.answer !== "shown") return [...notice, WORDS[answer.answer]].join(" ");
    }
    const narrow = tooNarrow(terminal.width());
    terminal.clear();
    const header = [state.sticky, ...notice].filter(Boolean);
    terminal.print([
      ...inForceScreen(answer.view, terminal.width()),
      ...narrow ? [] : ["Type the number of a line to lift it."],
      ...header.length ? ["", ...header] : [],
    ]);
    state.sticky = "";
    const choice = await terminal.ask("n next, p previous, b back: ");
    if (!choice) continue;
    notice = [];
    if (choice === "b") return "";
    if (choice === "n" && (page + 1) * PAGE_SIZE < answer.view.total) page += 1;
    if (choice === "p" && page > 0) page -= 1;
    if (narrow) continue;
    const line = answer.view.list[Number(choice) - 1];
    if (line) {
      notice = line.own ? ["That is your own account. No decision about it is made here."]
        : await liftFrom(session, line);
      if (!remember(state, notice.join(" "))) notice = [];
    }
  }
}
