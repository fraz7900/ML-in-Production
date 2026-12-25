// T-053 K3b: what the screens say. A line of the command holds only words written here, numbers, times and words from the
// contract's lists. Everything that a person wrote or chose freely stands on lines of its own, through `framed`.
import { ReportCategory, ReportContext } from "@yaarian/shared";

import { framed, MIN_WIDTH } from "./clean-text.js";
import type { InForce, ReportList } from "./read.js";
import type { ReportView } from "./report.js";

const known = (list: { options: string[] }, word: string): string =>
  list.options.includes(word) ? word.replaceAll("_", " ") : "unknown";
const category = (word: string) => known(ReportCategory, word);
const context = (word: string) => known(ReportContext, word);
const time = (date: Date) => `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`;
const yes = (value: boolean) => value ? "yes" : "no";
export function age(date: Date, now = Date.now()): string {
  const hours = Math.max(0, Math.floor((now - date.getTime()) / 3_600_000));
  return hours < 48 ? `${hours} h` : `${Math.floor(hours / 24)} days`;
}

export function listScreen(view: ReportList, retentionDays: number): string[] {
  return [
    `Open reports: ${view.reports} in ${view.lines} lines. Page ${view.page + 1}.`,
    ...view.list.map((line, i) => [`${i + 1}. ${category(line.category)}`, context(line.context), `${age(line.at)} old`,
      line.opened ? "opened" : "not opened", ...line.preserved ? ["preserved"] : [],
      ...line.count > 1 ? [`${line.count} reports by one person about one other`] : []].join(", ")),
    ...view.aboutYou ? [`Reports about you: ${view.aboutYou}. They cannot be read here. A report is deleted after `
      + `${retentionDays} days unless it is preserved.`] : [],
  ];
}

export function inForceScreen(view: InForce, width: number): string[] {
  const theirs = (text: string) => framed(text, Math.max(width, MIN_WIDTH));
  return [
    `In force now: ${view.total}. Page ${view.page + 1}.`,
    ...view.list.flatMap((line, i) => [
      `${i + 1}. ${line.status === "banned" ? "banned"
        : `suspended until ${line.until ? time(line.until) : "lifted"}`}, reason: ${line.reason.replaceAll("_", " ")}`,
      ...theirs(line.handle),
      ...line.deletedByPerson ? ["The person has deleted this account."] : [],
      line.own ? "Your own account. No decision about it is made here."
        : line.reports ? `Reports kept: ${line.reports}. A reporter has blocked this person: ${yes(line.reporterBlocked!)}.`
          : "No report about this person is kept any more.",
    ]),
  ];
}

export function reportScreen(view: ReportView, width: number): string[] {
  const theirs = (text: string) => framed(text, Math.max(width, MIN_WIDTH));
  const { reported, reporter, call, message, result } = view;
  return [
    `Report: ${category(view.category)}, from a ${context(view.context)}, ${time(view.at)}`
      + `${view.preserved ? ", preserved" : ""}`,
    ...result ? [`Closed by ${result.by} on ${time(result.at)}: ${result.outcome.replaceAll("_", " ")}`] : [],
    "Words of the reporter:", ...theirs(view.words ?? ""),
    ...message ? [`Reported message, sent ${time(message.sentAt)}:`, ...theirs(message.text)] : [],
    ...call ? [`Call: ${call.kind} call, ${time(call.at)}, ${call.answered ? "answered" : "not answered"}, the `
      + `${call.by === "reporter" ? "reporter" : "reported person"} called`] : [],
    view.friendsSince ? `The two are friends since ${time(view.friendsSince)}.` : "The two are not friends now.",
    `The reporter has blocked the reported person: ${yes(view.reporterBlocked)}.`,
    "",
    "Reported person:", ...theirs(reported.handle),
    "Interests and languages:", ...theirs(`${reported.interests.join(", ")}\n${reported.languages.join(", ")}`),
    `Account made: ${reported.createdAt ? `${age(reported.createdAt)} ago` : "not known"}`,
    `Now: ${reported.status}${reported.status === "suspended"
      ? ` until ${reported.until ? time(reported.until) : "lifted"}` : ""}${reported.reason ? `, reason: ${reported.reason}` : ""}`,
    ...reported.newerAccount ? ["This person has a newer account."] : [],
    ...reported.deletedByPerson ? ["The person has deleted this account."] : [],
    `Other reports about this person: by ${view.earlier.people} different people`,
    ...view.earlier.categories.map((row) => `  ${category(row.category)}: ${row.reports} by ${row.people} people`),
    `Earlier decisions: ${view.decisions.length || "none"}`,
    ...view.decisions.map((row) => `  ${time(row.at)}: ${row.action}${row.reason ? `, reason: ${row.reason}` : ""}`
      + `${row.until ? `, until ${time(row.until)}` : ""}`),
    "",
    "Reporter:", ...theirs(reporter.handle),
    `Reports by this person: ${reporter.reports} about ${reporter.people} people; closed as no breach: `
      + `${reporter.noBreach}, as false: ${reporter.falseReports}.`,
  ];
}
