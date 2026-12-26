// T-053 K3b: the menu. It reads; what changes something is in decisions.ts (a test holds that nothing else reaches it).
import { framed, MIN_WIDTH } from "./clean-text.js";
import { decideOnReport, liftFrom, reportChoices, type Deciding } from "./decisions.js";
import { findByHandle, inForce, listReports, PAGE_SIZE, stateNow } from "./read.js";
import { declineReport, readReport } from "./report.js";
import { inForceScreen, listScreen, reportScreen, TOO_NARROW } from "./screens.js";

const INVITE_DAYS = 14;
const formatCode = (code: string) => code.replace(/[^A-Za-z0-9]/g, "").replace(/(.{4})(?=.)/g, "$1 ");
const day = (date: Date | null) => date ? `${date.toISOString().slice(0, 10)} UTC` : "not known";

async function showCodeOnce(session: Session, code: string): Promise<string> {
  const { terminal } = session;
  terminal.clear();
  terminal.print([
    `Invitation code (valid ${INVITE_DAYS} days):`,
    formatCode(code),
    "Write it down or send it now. It is not shown again.",
  ]);
  await terminal.ask("Press Enter when you have written it down: ");
  terminal.clear();
  return "";
}

const INVITE_ERRORS = {
  barred: "That account is suspended or banned. No code was made.",
  still_living: "That person still has a living account. No code was made.",
  not_found: "That account is not there any more. No code was made.",
  busy: "Busy. No code was made. Try again.",
  not_stored: "It did not work. No code was made.",
  unsure: "It is not known whether a code was made. Look again in a minute.",
};

async function inviteCode(session: Session): Promise<string> {
  const { terminal } = session;
  if (terminal.width() < MIN_WIDTH) return TOO_NARROW;
  const before = await terminal.ask("Did this person have an account before? (yes/no) ");
  if (before === "yes") return lostPhone(session);
  if (before !== "no") return "";
  const result = await session.act.invite("nobody", INVITE_DAYS);
  if (result.answer !== "done") return INVITE_ERRORS[result.answer];
  return showCodeOnce(session, result.code);
}

async function issueLinkedCode(session: Session, accountId: string, afterClose: boolean): Promise<string> {
  const result = await session.act.invite(accountId, INVITE_DAYS);
  if (result.answer === "done") return showCodeOnce(session, result.code);
  if (afterClose && result.answer === "unsure") {
    return "The old account is closed. It is not known whether a code was made; nobody can see it. "
      + "Make a new one from Somebody lost their phone.";
  }
  if (afterClose) {
    return "The old account is closed. No code could be made now. You can make a linked code again from Somebody lost their phone.";
  }
  return INVITE_ERRORS[result.answer];
}

async function lostPhone(session: Session): Promise<string> {
  const { terminal, pool, reader } = session;
  if (terminal.width() < MIN_WIDTH) return TOO_NARROW;
  const handle = await terminal.ask("Type the exact handle: ");
  if (!handle) return "";
  const found = await findByHandle(pool, reader, handle);
  if (found.answer === "not_found") return "No account has that handle.";
  if (found.answer !== "shown") return WORDS[found.answer];
  const person = found.view;
  if (person.own) return "That is your own account. No decision about it is made here.";
  if (person.status === "suspended") return "That account is suspended. A lost phone cannot be closed this way.";
  if (person.status === "banned") return "That account is banned. A lost phone cannot be closed this way.";
  if (person.status === "closed") {
    if (person.hasLivingOnLine) return "That account is closed, and this person already has a newer living account.";
    const yes = await terminal.ask("That account is already closed. Make a linked invitation code now? Type yes: ");
    return yes === "yes" ? issueLinkedCode(session, person.accountId, false) : "";
  }
  if (terminal.width() < MIN_WIDTH) return TOO_NARROW;
  terminal.print([
    "",
    "Close this account because the person lost their phone.",
    ...framed({ unframed: person.handle }, Math.max(terminal.width(), MIN_WIDTH)),
    `Account since: ${day(person.createdAt)}.`,
    `Last used on this phone: about ${day(person.lastSignIn)}.`,
    "Only go on if you know this person and they asked you themselves.",
    "Friends and chats do not come back. Blocks and call restrictions carry over with the linked code.",
  ]);
  const typed = await terminal.ask("Type close to do it, or anything else to go back: ");
  if (typed !== "close") return "Nothing was done.";
  // Re-check before closing: refuse if deleted, suspended, banned or replaced after the screen was shown.
  const again = await findByHandle(pool, reader, handle);
  if (again.answer === "not_found") return "That account is not there any more. Nothing was done.";
  if (again.answer !== "shown") return WORDS[again.answer];
  if (again.view.accountId !== person.accountId) return "That account changed meanwhile. Nothing was done.";
  if (again.view.deletedByPerson) return "The person has deleted this account. Nothing was done.";
  if (again.view.status === "closed") return "That account is already closed. Nothing was done.";
  if (again.view.status !== "active") return "That account is suspended or banned. Nothing was done.";
  const closed = await session.act.closeAccount(person.accountId);
  if (closed.answer === "done") return issueLinkedCode(session, person.accountId, true);
  if (closed.answer === "unsure") {
    const now = await stateNow(pool, reader, { accountId: person.accountId });
    const state = now.answer === "shown" && "status" in now.view ? ` Now the person is ${now.view.status}.` : "";
    return `It is not known whether it was closed.${state} Look again in a minute.`;
  }
  if (closed.answer === "already") return "That account is already closed. Nothing was done.";
  if (closed.answer === "barred") return "That account is suspended or banned. Nothing was done.";
  if (closed.answer === "not_found") return "That account is not there any more. Nothing was done.";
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

export interface Session extends Deciding { retentionDays: number }

export async function runMenu(session: Session): Promise<void> {
  const { terminal, reader } = session;
  let notice = "";
  for (;;) {
    terminal.clear();
    terminal.print([
      ...reader.account === undefined
        ? ["Protection off: STAFF_ACCOUNT is not set, so reports about you are not hidden."] : [],
      ...notice ? [notice] : [],
      "1 open reports   2 in force now   3 Make an invitation code   4 Somebody lost their phone   q leave",
    ]);
    const choice = await terminal.ask("> ");
    notice = "";
    if (choice === "q") return;
    if (choice === "1") notice = await reports(session);
    if (choice === "2") notice = await bars(session);
    if (choice === "3") notice = await inviteCode(session);
    if (choice === "4") notice = await lostPhone(session);
  }
}

// Clamp to the last existing page when the current page vanishes (T-053 K3e / 559).
function clampPage(page: number, total: number): number {
  const last = Math.max(0, Math.ceil(total / PAGE_SIZE) - 1);
  return Math.min(page, last);
}

// Each returns what the main menu is to say.
async function reports(session: Session): Promise<string> {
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
    terminal.clear();
    terminal.print([...notice ? [notice] : [], ...listScreen(answer.view, session.retentionDays)]);
    const choice = await terminal.ask("Number to open, n next, p previous, b back: ");
    notice = "";
    if (choice === "b") return "";
    if (choice === "n" && (page + 1) * PAGE_SIZE < answer.view.lines) page += 1;
    if (choice === "p" && page > 0) page -= 1;
    const line = answer.view.list[Number(choice) - 1];
    if (line) notice = await report(session, line.reportId);
  }
}

async function openWithQuestion(session: Session, id: string) {
  const { terminal, pool, reader } = session;
  const first = await readReport(pool, reader, id);
  if (first.answer !== "you_know_them") return { answer: first };
  if (await terminal.ask("You know one of these two people. Read it anyway? Type yes: ") !== "yes") {
    const declined = await declineReport(pool, reader, id);
    return { declined: declined.answer === "noted" ? "Not read." : WORDS[declined.answer] };
  }
  return { answer: await readReport(pool, reader, id, { confirmed: true }) };
}

function nextInPair(pair: string[], currentId: string, seen: Set<string>): string {
  const idx = pair.indexOf(currentId);
  if (idx !== -1) return pair[(idx + 1) % pair.length]!;
  const unseen = pair.find((other) => !seen.has(other));
  if (unseen) return unseen;
  seen.clear();
  return pair[0]!;
}

async function report(session: Session, id: string): Promise<string> {
  const { terminal, pool, reader } = session;
  const opened = await openWithQuestion(session, id);
  if ("declined" in opened) return opened.declined;
  let answer = opened.answer;
  let notice: string[] = [];
  const seen = new Set<string>([id]);
  // Every screen that follows clears first, and so does leaving.
  for (;;) {
    if (answer.answer !== "shown") {
      const keep = notice[0] === "Done." || notice[0] === "Closed." || notice[0] === "It is not known whether it was done.";
      if (keep) return [...notice, "Only the report could not be shown."].join(" ");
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
    let typed: string;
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
      if ("declined" in nextOpened) return nextOpened.declined;
      answer = nextOpened.answer;
      continue;
    }
    if (!chosen) return "";
    notice = await decideOnReport(session, view, chosen.word);
    // Read the same open report again without a second open_report log line (T-053 K3d2 / 483).
    answer = await readReport(pool, reader, id, { confirmed: true, logOpen: false });
  }
}

async function bars(session: Session): Promise<string> {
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
    terminal.clear();
    terminal.print([...inForceScreen(answer.view, terminal.width()), "Type the number of a line to lift it.",
      ...notice.length ? ["", ...notice] : []]);
    const choice = await terminal.ask("n next, p previous, b back: ");
    notice = [];
    if (choice === "b") return "";
    if (choice === "n" && (page + 1) * PAGE_SIZE < answer.view.total) page += 1;
    if (choice === "p" && page > 0) page -= 1;
    const line = answer.view.list[Number(choice) - 1];
    if (line) notice = line.own ? ["That is your own account. No decision about it is made here."]
      : await liftFrom(session, line);
  }
}
