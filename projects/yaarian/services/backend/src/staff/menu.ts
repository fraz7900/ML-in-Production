// T-053 K3b1: the menu that only reads. No decision is reachable from here (a test holds it).
import type { Pool } from "pg";

import { inForce, listReports, type Reader } from "./read.js";
import { declineReport, readReport } from "./report.js";
import { inForceScreen, listScreen, reportScreen } from "./screens.js";
import type { Terminal } from "./terminal.js";

const WORDS = {
  busy: "Busy. Try again.",
  not_shown: "The database did not answer. Nothing is shown.",
  not_found: "That report is not there any more.",
  about_you: "That report is about you. It cannot be read here.",
  not_asked: "Not read.",
};

export interface Session { terminal: Terminal; pool: Pool; reader: Reader; retentionDays: number }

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
    if (choice === "n" && (page + 1) * answer.view.list.length < answer.view.lines) page += 1;
    if (choice === "p" && page > 0) page -= 1;
    const line = answer.view.list[Number(choice) - 1];
    if (line) notice = await report(session, line.reportId);
  }
}

async function report({ terminal, pool, reader }: Session, id: string): Promise<string> {
  let answer = await readReport(pool, reader, id);
  if (answer.answer === "you_know_them") {
    if (await terminal.ask("You know one of these two people. Read it anyway? Type yes: ") !== "yes") {
      const declined = await declineReport(pool, reader, id);
      return declined.answer === "noted" ? "Not read." : WORDS[declined.answer];
    }
    answer = await readReport(pool, reader, id, { confirmed: true });
  }
  if (answer.answer !== "shown") return answer.answer === "you_know_them" ? WORDS.not_shown : WORDS[answer.answer];
  terminal.clear();
  terminal.print(reportScreen(answer.view, terminal.width()));
  // Every screen that follows clears first, and so does leaving.
  while (await terminal.ask("b back: ") !== "b");
  return "";
}

async function bars({ terminal, pool, reader }: Session): Promise<string> {
  let page = 0;
  for (;;) {
    const answer = await inForce(pool, reader, page);
    if (answer.answer !== "shown") return WORDS[answer.answer];
    terminal.clear();
    terminal.print(inForceScreen(answer.view, terminal.width()));
    const choice = await terminal.ask("n next, p previous, b back: ");
    if (choice === "b") return "";
    if (choice === "n" && (page + 1) * answer.view.list.length < answer.view.total) page += 1;
    if (choice === "p" && page > 0) page -= 1;
  }
}
