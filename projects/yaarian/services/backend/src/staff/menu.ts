// T-053 K3b: the menu. It reads; what changes something is in decisions.ts (a test holds that nothing else reaches it).
import { decideOnReport, liftFrom, reportChoices, type Deciding } from "./decisions.js";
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
      "1 open reports   2 in force now   q leave",
    ]);
    const choice = await terminal.ask("> ");
    notice = "";
    if (choice === "q") return;
    if (choice === "1") notice = await reports(session);
    if (choice === "2") notice = await bars(session);
  }
}

// Each returns what the main menu is to say.
async function reports(session: Session): Promise<string> {
  const { terminal, pool, reader } = session;
  let page = 0;
  let notice = "";
  for (;;) {
    const answer = await listReports(pool, reader, page);
    if (answer.answer !== "shown") return WORDS[answer.answer];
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

async function report(session: Session, id: string): Promise<string> {
  const { terminal, pool, reader } = session;
  let answer = await readReport(pool, reader, id);
  if (answer.answer === "you_know_them") {
    if (await terminal.ask("You know one of these two people. Read it anyway? Type yes: ") !== "yes") {
      const declined = await declineReport(pool, reader, id);
      return declined.answer === "noted" ? "Not read." : WORDS[declined.answer];
    }
    answer = await readReport(pool, reader, id, { confirmed: true });
  }
  let notice: string[] = [];
  // Every screen that follows clears first, and so does leaving.
  for (;;) {
    if (answer.answer !== "shown") {
      const done = notice[0] === "Done." || notice[0] === "Closed.";
      if (done) return [...notice, "Only the report could not be shown."].join(" ");
      return [...notice, answer.answer === "you_know_them" ? WORDS.not_shown : WORDS[answer.answer]].join(" ");
    }
    const { view } = answer;
    const choices = reportChoices(view);
    terminal.clear();
    terminal.print([...reportScreen(view, terminal.width()), ...notice.length ? ["", ...notice] : []]);
    const offered = choices.map((choice) => `${choice.letter} ${choice.word === "empty" ? "empty bio" : choice.word}, `).join("")
      + (view.samePair.length > 0 ? `m more reports (${view.samePair.length}), ` : "");
    let typed: string;
    let chosen;
    do {
      typed = await terminal.ask(`${offered}b back: `);
      chosen = choices.find((choice) => choice.letter === typed);
    } while (typed !== "b" && typed !== "m" && !chosen);
    if (typed === "m" && view.samePair.length > 0) {
      id = view.samePair[0]!;
      answer = await readReport(pool, reader, id, { confirmed: true });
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
    const answer = await inForce(pool, reader, page);
    if (answer.answer !== "shown") return [...notice, WORDS[answer.answer]].join(" ");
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
