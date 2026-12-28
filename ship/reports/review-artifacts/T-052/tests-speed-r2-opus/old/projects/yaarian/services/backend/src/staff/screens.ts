// T-053 K3b: what the screens say. A line of the command holds only words written here, numbers, times and words from the
// contract's lists. Everything that a person wrote or chose freely stands on lines of its own, through `framed`.
import { ReportCategory, ReportContext } from "@yaarian/shared";

import { framed, MIN_WIDTH, type Theirs } from "./clean-text.js";
import type { InForce, ReportList } from "./read.js";
import type { ReportView } from "./report.js";

const GONE = "This account is closed. If the person has registered again, that is not seen here.";
export const TOO_NARROW = "Window is too narrow (under 24 columns). Make it wider to read reports.";
// The single narrow-window check used by screens, menu, decisions and terminal redraw (F-T-053-465).
export const tooNarrow = (width: number): boolean => width < MIN_WIDTH;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const said = (word: string) => word.replaceAll("_", " ");
const known = (list: { options: string[] }, word: string): string =>
  list.options.includes(word) ? word.replaceAll("_", " ") : "unknown";
const category = (word: string) => known(ReportCategory, word);
const context = (word: string) => known(ReportContext, word);
const time = (date: Date) => `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`;
const yes = (value: boolean) => value ? "yes" : "no";
// No report left means that it is not known, which is not the same as no.
const blocked = (value: boolean | null) => value === null ? "not known" : yes(value);
const framer = (width: number) => (text: Theirs | null) => framed(text, Math.max(width, MIN_WIDTH));
export function age(date: Date, now = Date.now()): string {
  const hours = Math.max(0, Math.floor((now - date.getTime()) / 3_600_000));
  return hours < 48 ? `${hours} h` : `${Math.floor(hours / 24)} days`;
}

function opened({ count, unopened }: { count: number; unopened: number }): string {
  if (unopened === 0) return "opened";
  return unopened === count ? "not opened" : `${unopened} not opened`;
}

export function listScreen(view: ReportList, retentionDays: number): string[] {
  const { reports, keptUntil } = view.aboutYou;
  return [
    `Open reports: ${view.reports} in ${view.lines} lines. Page ${view.page + 1}.`,
    ...view.list.map((line, i) => [`${i + 1}. ${category(line.category)}`, context(line.context), `${age(line.at)} old`,
      opened(line), ...line.preserved ? ["preserved"] : [],
      ...line.count > 1 ? [`${line.count} reports by one person about one other`] : []].join(", ")),
    ...reports ? [`Reports about you: ${reports}. They cannot be read here. `
      + `${keptUntil ? `The longest of them is kept until ${time(keptUntil)}. ` : ""}`
      + `A report is deleted after ${retentionDays} days unless it is preserved.`] : [],
  ];
}

export function inForceScreen(view: InForce, width: number): string[] {
  if (width < MIN_WIDTH) return [TOO_NARROW];
  const theirs = framer(width);
  return [
    `In force now: ${view.total}. Page ${view.page + 1}.`,
    ...view.list.flatMap((line, i) => [
      `${i + 1}. ${line.status === "banned" ? "banned"
        : line.status === "suspended" ? `suspended until ${line.until ? time(line.until) : "lifted"}`
          : line.status}, reason: ${(line.reason ?? "rules").replaceAll("_", " ")}`,
      ...line.handle ? theirs(line.handle) : [GONE],
      ...line.deletedByPerson ? ["The person has deleted this account."] : [],
      line.own ? "Your own account. No decision about it is made here."
        : line.reports ? `Reports kept: ${line.reports}. A reporter has blocked this person: ${blocked(line.reporterBlocked)}.`
          : "No report about this person is kept any more.",
    ]),
  ];
}

function callLines(call: ReportView["call"]): string[] {
  if (call === null) return [];
  if (call === "not_stored") return ["Call: nothing about the call is stored any more."];
  return [`Call: ${call.kind} call, ${time(call.at)}, ${call.answered ? "answered" : "not answered"}, the `
    + `${call.by === "reporter" ? "reporter" : "reported person"} called`];
}

function friendshipLine(friendship: ReportView["friendship"]): string {
  if (!friendship) return "No friendship between the two is stored.";
  if (friendship === "not_stored") return "Whether the two were friends is not stored any more.";
  if (friendship.closed) {
    return `The two were friends since ${time(friendship.since)} until the account was closed `
      + `(${friendship.until!.toISOString().slice(0, 10)} UTC).`;
  }
  if (friendship.until) return `The two were friends from ${time(friendship.since)} to ${time(friendship.until)}.`;
  const hidden = friendship.hiddenWhileBarred ? " The friend does not see the person while the suspension lasts." : "";
  return `The two are friends since ${time(friendship.since)}.${hidden}`;
}

function bioLines(view: ReportView, width: number): string[] {
  const theirs = framer(width);
  const { keptBio, reported } = view;
  const hidden = !reported.handle || reported.deletedByPerson;
  return [
    ...keptBio ? ["Bio kept with this report:", ...theirs(keptBio)] : [],
    ...hidden ? ["Bio now: not shown."] : reported.bio ? ["Bio now:", ...theirs(reported.bio)] : ["Bio now: none."],
    ...keptBio && !hidden ? [`The bio now is ${reported.bio?.unframed === keptBio.unframed ? "" : "not "}the one that was reported.`]
      : [],
  ];
}

function reportedLines(view: ReportView, width: number): string[] {
  const theirs = framer(width);
  const { reported, others } = view;
  // Both lists are the person's words, so they stand in one frame.
  const chosen = [reported.interests, reported.languages].map((list) => list.map((item) => item.unframed).join(", "));
  return [
    "Reported person:", ...reported.handle ? theirs(reported.handle) : [GONE],
    // Emptied lists would read as if the person had chosen none (F-T-052-1402).
    ...reported.profileErased ? ["Interests and languages of the reported account: not stored any more."]
      : ["Interests and languages of the reported account:", ...theirs({ unframed: chosen.join("\n") })],
    ...bioLines(view, width),
    `Reported account made: ${reported.createdAt ? `${age(reported.createdAt)} ago` : "not known"}`,
    `Now: ${reported.status}${reported.status === "suspended"
      ? ` until ${reported.until ? time(reported.until) : "lifted"}` : ""}`
      + `${reported.reason ? `, reason: ${said(reported.reason)}` : ""}`,
    ...reported.newerAccount ? ["This person has a newer account."] : [],
    ...reported.closedByStaff ? ["We closed this account."]
      : reported.deletedByPerson ? ["The person has deleted this account."] : [],
    `Other reports about this person: ${others.reports}, by ${plural(others.otherPeople, "other person", "other people")}; `
      + `${others.byThisReporter} by this reporter.`,
    `Of the other reports, closed as no breach: ${others.noBreach}, as false: ${others.falseReports}.`,
    ...others.categories.map((row) => `  ${category(row.category)}: ${row.reports} by ${plural(row.people, "person", "people")}`),
    `Earlier decisions: ${view.decisions.length || "none"}`,
    ...view.decisions.map((row) => `  ${time(row.at)}: ${row.action === "empty_bio" ? "empty bio" : row.action}${row.reason ? `, reason: ${said(row.reason)}` : ""}`
      + `${row.until ? `, until ${time(row.until)}` : ""}`),
  ];
}

export function reportScreen(view: ReportView, width: number): string[] {
  if (width < MIN_WIDTH) return [TOO_NARROW];
  const theirs = framer(width);
  const { reporter, message, result } = view;
  const pos = view.samePair.indexOf(view.reportId);
  const pairNote = view.samePair.length > 1 && pos >= 0 ? ` (${pos + 1} of ${view.samePair.length})` : "";
  return [
    `Report: ${category(view.category)}, from a ${context(view.context)}, ${time(view.at)}`
      + `${view.preserved ? ", preserved" : ""}${pairNote}`,
    ...result ? [`Closed by ${result.by} on ${time(result.at)}: ${result.outcome.replaceAll("_", " ")}`] : [],
    ...result?.note ? ["Note on the result:", ...theirs(result.note)] : [],
    "Words of the reporter:", ...theirs(view.words),
    ...message ? [`Reported message, sent ${time(message.sentAt)}:`, ...theirs(message.text)] : [],
    ...callLines(view.call),
    friendshipLine(view.friendship),
    `The reporter has blocked the reported person: ${yes(view.reporterBlocked)}.`,
    "",
    ...reportedLines(view, width),
    "",
    "Reporter:", ...reporter.handle ? theirs(reporter.handle) : [GONE],
    `Reports by this person: ${reporter.reports} about ${plural(reporter.people, "person", "people")}; closed as no breach: `
      + `${reporter.noBreach}, as false: ${reporter.falseReports}.`,
  ];
}
