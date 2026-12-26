// Writes the three result files into data/ of the worktree, and checks their form.
import { readFileSync, writeFileSync } from "node:fs";

const S = "projects/yaarian/services/backend/src/staff/";
const B = "projects/yaarian/services/backend/";
const D = "data/t053-k3d-opus-r1/";
const finding = (id, severity, klass, status, file, line, title, evidence, test) =>
  ({ id, severity, class: klass, status, file, line, title, evidence, test, decision: null });
const T = (n) => `F-T-053-${n}`;

const k3d1 = {
  summary: "PASS. T-053 K3d1, 15a85acf..546a5a90, round 1, fresh Opus. No BLOCKER, no MAJOR; six MINOR. The three MAJOR of the last round (442, 461, 476) are fixed. "
    + "476: for suspend, ban, lift, preserve and close, 19 changes between the confirmation and the typed word (another reader, deletion, registering anew, lift, ban, other reason, other end) all end in 'It changed meanwhile. Nothing was done.'; no table changed, no log line, no loop, and the next try works. Changes that do not matter (another report, a block, a new profile, the reporter registering again, the report opened by another reader) hold nobody up. "
    + "461: the real command in tmux at 40 and 12 lines, left with Ctrl-C, Ctrl-D, SIGTERM, SIGHUP or after cut connections: nothing on the screen or in the scrollback; Ctrl-Z see 549. "
    + "442: random histories (7645 comparisons) were wrong in 4, all of them finding 546. "
    + "Checks: 18 files, 264 tests pass (src/staff and the lock scans); typecheck and eslint of src/staff clean. "
    + "Not verified: terminals other than tmux; the command in the server's image; an uncaught exception outside the menu, which by reading (main.ts, failed()) ends without clearing; faults in main.ts and terminal.ts beyond the order of clearing, because the tests start the command as a process of its own.",
  findings: [
    finding(T(442), "MAJOR", "new", "fixed", `${S}read.ts`, 99, "The report says that the two are friends when one of the accounts is closed and the friendship is gone",
      "[missing context] Fixed: one function for the report and for 'in force now'; closed accounts, a deletion while suspended, unfriending before the closing and a ban are told truly in the histories. A rest in lines of three accounts is F-T-053-546.",
      `${D}histories.probe.test.ts; src/staff/k3d1-repro.test.ts`),
    finding(T(461), "MAJOR", "new", "fixed", `${S}terminal.ts`, 45, "After Ctrl-C or Ctrl-D at a report its words stay in the terminal's scrollback",
      "[missing context] Fixed: 2J, then 3J. Real command in tmux, five ways out at 40 and 12 lines: nothing is left. Ctrl-Z is F-T-053-549.",
      `${D}terminal.probe.test.ts (what stays)`),
    finding(T(476), "MAJOR", "new", "fixed", `${S}decisions.ts`, 244, "The confirmation says what was true when the list was read, and the decision is done on what is true now",
      "[missing context] Fixed: read anew before the confirmation, compared under the account's key in the same transaction, answer changed. 19 changes, all refused, nothing stored.",
      `${D}now.probe.test.ts; stale.probe.test.ts`),
    finding(T(477), "MINOR", "new", "fixed", `${S}decisions.ts`, 246, "The confirmation of a ban does not say that the person has deleted the account",
      "[missing context] Fixed; seen on the confirmation. No test holds it (fault ban-deleted-unsaid stays green, F-T-053-551).", `${D}stale.probe.test.ts (ban, nothing stale)`),
    finding(T(478), "MINOR", "new", "fixed", `${S}decisions.ts`, 268, "'Nothing that ended comes back' hides that the friendships do",
      "[missing context] Fixed: the confirmation of a lift says that friends see the person again, and what does not come back.", `${D}sentences.probe.test.ts`),
    finding(T(480), "MINOR", "new", "fixed", `${S}menu.ts`, 71, "'Done. Busy. Try again.' after a decision that was done",
      "[ordinary mistake] Fixed: 'Done. Only the report could not be shown.' No test holds it (F-T-053-551).", `${D}sentences.probe.test.ts`),
    finding(T(481), "MINOR", "new", "fixed", `${S}main.ts`, 73, "Ctrl-C while a decision runs: it is done, and nothing says so",
      "[missing context] Fixed: after Ctrl-C in a running suspension the last line says 'The last decision was done.', and it was. A rest is F-T-053-550.", `${D}terminal.probe.test.ts (Ctrl-C while a decision runs)`),
    finding(T(482), "MINOR", "new", "fixed", `${S}decisions.ts`, 120, "After unsure the screen gives the state as final, and only the README says to look once more",
      "[missing context] Fixed: 'Look again in a minute.' stands beside the state, and a test notices when it is missing.", `${D}cuts.probe.test.ts`),
    finding(T(546), "MINOR", "new", "open", `${S}read.ts`, 99, "With three accounts of one phone an older friendship is told instead of the last one",
      "[missing context] Friends; the person is banned, lifted and registers anew; friends again; the person blocks the other; the person registers anew. The report says 'were friends since ... until the account was closed' about the first friendship; the last one was ended by a block. ORDER BY removed_at DESC NULLS FIRST puts every friendship that ended by a closing (removed_at is null) before one that was removed. The sentence is true of the older one, but it hides the last end. Order by the real end: removed_at, or the closing of the account. Beside it, small: 'while the suspension lasts' is also said of a ban.",
      `${D}histories.probe.test.ts`),
    finding(T(547), "MINOR", "new", "open", `${S}decisions.ts`, 246, "The confirmation shows the old name when the person has registered anew under another one",
      "[missing context] The report is open, the person deletes and registers anew under another name, the reader types s. The confirmation says 'This is a newer account of the same phone.' and, under About:, the name of the old account, while the decision meets the new one. The name comes from the report that was read earlier, not from the reading just before the confirmation. The same for a lift (line 269). The person is the right one; only the name is not.",
      `${D}now.probe.test.ts (the name on the confirmation; in force now)`),
    finding(T(548), "MINOR", "new", "open", `${S}decisions.ts`, 120, "After 'It changed meanwhile' the screen does not say what changed",
      "[missing context] Close refused because the report was preserved meanwhile: 'Now the report is not closed.' Another reason or another end: 'Now the person is suspended.', which the reader knew. The end is compared but stands nowhere on the confirmation. Nothing wrong is stored; the reader has to find the difference alone. Say reason and end, and for a report both preserved and closed.",
      `${D}now.probe.test.ts (476 matrix)`),
    finding(T(549), "MINOR", "new", "open", `${S}terminal.ts`, 36, "Ctrl-Z leaves the report on the screen, and the text says wrongly that nothing can be done",
      "[missing context] In tmux, Ctrl-Z at a report: the shell comes back under the reporter's words. The build text calls this a limit of the terminal ('suspends the process at the kernel/TTY level before the command can clear'). It is not: node:readline reads Ctrl-Z itself and gives a SIGTSTP event to a listener. tstp.mjs clears in that listener and then stops: nothing is left. MINOR, because the command still runs, clears when it is left, and the text did say that something remains. Add the listener, print the screen again on SIGCONT.",
      `${D}terminal.probe.test.ts (Ctrl-Z at a report, and coming back); node ${D}tstp.mjs run`),
    finding(T(550), "MINOR", "new", "open", `${S}main.ts`, 74, "Ctrl-C at the confirmation of a second decision says 'The last decision was done.'",
      "[ordinary mistake] Suspend one person, open the next report, start a suspension, Ctrl-C at the typed word: the last line is 'The last decision was done.' It means the first one; the second person is still active. The state is never set back to idle. Set it back when a new decision is asked, or name the decision in the line.",
      `${D}terminal.probe.test.ts (Ctrl-C at the confirmation of a second decision)`),
    finding(T(551), "MINOR", "new", "open", `${S}k3d1-repro.test.ts`, 1, "Several repairs of this slice are held by no test",
      "[ordinary mistake] Planted, loaded, all of src/staff green: never-tracked (nothing told after Ctrl-C, 481), done-then-busy (480), changed-no-state, ban-deleted-unsaid (477), newer-unsaid-in-bar and lift-newer-unsaid, suspend-carries-nothing and close-carries-nothing (476: the menu passes no expected state for suspend and close), expected-no-until, confirm-never-newer, close-tracked-as-not-done (481), ship-latest-end and ship-any-order (442). The code is right today; the two of 476 are the ones to hold first. Run at 181c69bc, which contains this slice.",
      `${D}faults-k3d.mjs, logs/k3d2-faults.log`),
  ],
};

const k3d2 = {
  summary: "FAIL. T-053 K3d2, 546a5a90..181c69bc, round 1, fresh Opus. One MAJOR (F-T-053-556): in a flood line of three or more reports, m goes to and fro between the first two, so the others cannot be opened, against point 8 of the build brief. Three new MINOR; 463, 465, 468 and 479 stay open in part. "
    + "What holds: the 476 matrix of K3d1 also here; 7292 comparisons of random histories without one wrong sentence; one act, one true line in the log; no page after the last; every cut of the connection is told truthfully, a cut COMMIT as not known; 'start the command again' when the reader's account is gone; reading changes no table but the reading lines and opened_at. "
    + "Own faults, fsModuleCache off: 62 planted, 59 loaded, 28 of them red and 31 green (three in main.ts did not load, because its tests start a process; the green ones stand under 468, 479, 491 and F-T-053-551). "
    + "Checks: 19 files, 285 tests pass (src/staff and the lock scans); typecheck and eslint of src/staff clean. This version also runs beside the columns of migration 040 without telling or erasing any of them. "
    + "Not verified: terminals other than tmux; the command in the server's image.",
  findings: [
    finding(T(556), "MAJOR", "new", "open", `${S}menu.ts`, 88, "m reaches only the first two reports of a flood line",
      "[ordinary mistake] Three reports of one person about another: open the line, type m again and again. The screen offers 'm more reports (2)' each time, and shows report 1, 2, 1, 2 ...; the third never comes. With five, three are never seen. menu.ts takes view.samePair[0], and report.ts gives the others in order of time without the present one, so the oldest other is always taken. Point 8 of the build brief: 'every report of a flood line can be opened'. The reader is told that there are more, may decide on a person without the worst of them, and gets there only by closing the earlier ones first, which is what 463 was about. The test has two reports, the one number that works. Take the next one after the present id and begin again after the last; test with three.",
      `${D}flood.probe.test.ts (a line of 3 reports, a line of 5 reports: red; of 2: green)`),
    finding(T(557), "MINOR", "new", "open", `${S}menu.ts`, 87, "After a decision and m, 'Done.' stands under the next report",
      "[ordinary mistake] Preserve the first report, then m: the second report is shown with 'Done.' under it, though it is not preserved. The notice is not emptied when m changes the report. If that reading fails, the screen says 'Done. Only the report could not be shown.' about something else.",
      `${D}flood.probe.test.ts (what was decided on one report does not stand under the next one)`),
    finding(T(558), "MINOR", "new", "open", `${S}menu.ts`, 92, "m at a report without others leaves the report",
      "[ordinary mistake] After the last other report is closed, or by habit, m is not among the choices and falls through to 'back'. Nothing is stored. Ask again instead, as for a word that is not known.",
      `${D}flood.probe.test.ts (m where there is nothing more)`),
    finding(T(559), "MINOR", "new", "open", `${S}menu.ts`, 50, "After the only line of the last page is closed, an empty page 2 stands there",
      "[ordinary mistake] 11 lines, page 2, the one line there is closed: 'Open reports: 10 in 10 lines. Page 2.' with nothing under it. Going on is bounded now, but a page that has vanished is not left. Take the last page that exists.",
      `${D}flood.probe.test.ts (the last page: its only line is closed)`),
    finding(T(462), "MINOR", "new", "fixed", `${S}menu.ts`, 50, "n goes on from the last page to empty ones", "[ordinary mistake] Fixed in both lists. A rest is F-T-053-559.", `${D}sentences.probe.test.ts (PAGES)`),
    finding(T(463), "MINOR", "new", "open", `${S}menu.ts`, 88, "The other reports of a flood line cannot be read before the first one is closed",
      "[missing context] Repaired for a line of two only: see F-T-053-556, which carries the weight.", `${D}flood.probe.test.ts`),
    finding(T(464), "MINOR", "new", "fixed", `${S}menu.ts`, 72, "'The database did not answer' is also said when it did", "[ordinary mistake] Fixed; a reader whose account is gone is told to start the command again.", `${D}old.probe.test.ts`),
    finding(T(465), "MINOR", "new", "open", `${S}decisions.ts`, 267, "In a window under 24 columns a person's words can begin a line without the bar",
      "[ordinary mistake] Fixed for the report and for 'in force now', which show only the wish for a wider window. A rest, at 18 columns: under that wish the choices p, s, x and c are still offered, and the confirmation of a suspension prints the person's name. So somebody can be suspended by a reader who was shown nothing of the report. Taken by the letter this is against point 8 ('no words of people are shown, only the wish for a wider window'); I leave it MINOR because the name is only a handle, stands behind its bar, and no sign of it can imitate the command. Repair it with 556: ask nothing but b under 24 columns, also at the confirmation.",
      `${D}now.probe.test.ts (the narrow window)`),
    finding(T(466), "MINOR", "new", "fixed", `${S}screens.ts`, 105, "'The person no longer has an account' is more than is known", "[missing context] Fixed, and held by a test.", "src/staff/k3d2-points.test.ts"),
    finding(T(467), "MINOR", "new", "fixed", `${S}screens.ts`, 105, "Interests, languages and age are those of the old account under the name of the new one", "[missing context] Fixed, and held by a test.", "src/staff/k3d2-points.test.ts"),
    finding(T(468), "MINOR", "new", "open", `${S}k3d2-points.test.ts`, 73, "Almost no sentence of the screens is held by a test",
      "[ordinary mistake] Point 10 asks for every sentence in a table; the table has ten, all of one report. Loaded and green: answered-swapped (a call answered or not), caller-swapped, block-swapped, unknown-block-is-no, others-swapped, banned-as-suspended, own-line-hidden, in-force-deleted-unsaid, current-reason-unsaid, more-not-offered, more-of-anybody and more-closed-too (m), message-raw (the message without its bar), confirm-logs (the reading before a confirmation writes a list line, which the test of 483 filters out). The sentences are right today, by 7292 comparisons; nothing notices when one turns round. message-raw, caller-swapped and block-swapped first.",
      `${D}faults-k3d.mjs, logs/k3d2-faults.log; sentences.probe.test.ts and histories.probe.test.ts compare with what is stored`),
    finding(T(479), "MINOR", "new", "open", `${S}k3d2-points.test.ts`, 19, "A ban is offered with the reason review, and the person then reads that they broke the rules",
      "[missing context] The act is fixed: review for a suspension only, and what the person will read stands under each reason and is what the app says, for a ban too. The test asked for is not there in full: for rules, harassment and spam it looks for pieces typed into the test itself, not for PERSON_READS. Loaded and green: reads-swapped (harassment and spam exchanged), reads-opening-changed ('Your account is suspended.' changed), reads-unsaid (the line left out). Compare the whole sentence of every reason, and the screen.",
      `${D}faults-k3d.mjs (reads-swapped, reads-opening-changed, reads-unsaid)`),
    finding(T(483), "MINOR", "new", "fixed", `${S}read.ts`, 148, "The log says that lists were read when only one state was asked",
      "[missing context] Fixed: a sitting with m and a suspension writes list, open_report, open_report, suspend, list.", `${D}flood.probe.test.ts (log lines of a sitting)`),
    finding(T(484), "MINOR", "new", "fixed", `${S}k3d2-points.test.ts`, 164, "Three faults of the decisions that no test notices", "[ordinary mistake] Fixed: a test for each of the three.", "src/staff/k3d2-points.test.ts (468, 484; 484)"),
    finding(T(491), "MINOR", "new", "fixed", `${S}k3d2-points.test.ts`, 32, "No test sees the end judged before the log line is written",
      "[ordinary mistake] Fixed in the weakest form: the test reads the source and compares two positions. It notices the line being moved, not another way to the same mistake. My planted fault end-before-log stays green only because the test reads the file on the disk.", "src/staff/k3d2-points.test.ts (491)"),
  ],
};

const U = (n) => `F-T-055-${n}`;
const b1 = {
  summary: "PASS. T-055 b1, 7469e817..6296d1a4 without the contract, round 1, fresh Opus. No BLOCKER, no MAJOR; two MINOR. "
    + "The bio: every GET route in 14 situations. Only the profile and discovery show it, to a stranger, a friend, somebody asked and in a call; nobody sees it after a block either way (also by the phone's other account), a suspension, a ban, a deletion, without a profile or without the declaration of age; no sign-in and a suspended viewer get nothing. No key keeps, null empties, text replaces, also with four writes at once; what the contract refuses is refused with nothing stored. Bios that today's rules refuse, up to 640 UTF-16 units, are given in every route and copied into a report. A thousand changes: 20 in an hour, then 429; a write without the key and other people are not held. No bio in a log line or an error, also when the database refuses the row. "
    + "The copy: raced with changes, a deletion and seven reports at once, 12 rounds, always a bio that was there; none for chat and call; it stays with a preserved report after change and deletion. "
    + "The opener: all ten questions and no hello, the same for both sides, once under a triple acceptance, the first of two that cross, gone with the friendship and not in the next one, no message, no warm-up, an unknown prompt is left out. "
    + "Migration 040: 27 ms with 100,000 accounts, friendships and reports, no table rewritten; K3d2, a version without it, runs beside the new columns and erases none. "
    + "Own faults: 20 planted and loaded, 15 red, 5 green (F-T-055-82). Checks: 48 files, 864 tests pass (profiles, friends, reports, block, migrations, staff, lock scans); typecheck and eslint of the changed files clean. "
    + "By design, worth knowing: the copy is the bio at the moment of the report, so a person who empties the bio first leaves none; a deleted account keeps its bio in the row until the erasing job of T-052 E6 exists. "
    + "Not verified: the contract itself (reviewed by somebody else); the staff side and the app (later slices); a real production database.",
  findings: [
    finding(U(81), "MINOR", "new", "open", `${B}migrations/040_bio_and_opener.sql`, 28, "The migration can deadlock with a server that still runs, and the README says so only for older databases",
      "[missing context] 040 takes accounts, friendships and reports exclusively, one after the other, in one transaction. A request that has read a friendship and then asks for an account deadlocks with it: tried, the migration ended with 40P01 and the new server would not start. A long read of reports makes it wait while every request for an account waits behind it. Nothing is half done, and starting again helps. Earlier migrations of accounts have the same form, and one instance is the rule of Milestone 1. The README (line 25) asks to stop the old server only below 022: say it for 040 too, or in general.",
      `${D}migration.probe.test.ts at 6296d1a4`),
    finding(U(82), "MINOR", "new", "open", `${B}src/bio-opener.test.ts`, 92, "Five faults that no test notices",
      "[ordinary mistake] Loaded and green: limit-by-the-minute (20 a minute in place of 20 an hour, 60 times as many), limit-not-for-null (emptying is not counted), unknown-prompt-throws (one friendship with a prompt that is no longer known makes the whole list of friends an error), bio-with-a-call (a report from a call keeps the bio too; the database check then refuses it and the report is lost), opener-language-lost (no question has a language yet, so nothing can show it). The first, third and fourth are worth a line each.",
      `${D}faults-b1.mjs, logs/b1-faults.log`),
  ],
};

const SEVERITY = ["BLOCKER", "MAJOR", "MINOR"];
const STATUS = ["open", "fixed", "deferred", "regressed"];
for (const [name, file, range] of [["t053-k3d1-opus-r1", k3d1, /^F-T-053-\d+$/], ["t053-k3d2-opus-r1", k3d2, /^F-T-053-\d+$/], ["t055-b1-opus-r1", b1, /^F-T-055-\d+$/]]) {
  const url = new URL(`../${name}.json`, import.meta.url);
  writeFileSync(url, `${JSON.stringify(file, null, 2)}\n`);
  const read = JSON.parse(readFileSync(url, "utf8"));
  const ids = read.findings.map((one) => one.id);
  const good = new Set(ids).size === ids.length && read.findings.every((one) => range.test(one.id) && SEVERITY.includes(one.severity)
    && STATUS.includes(one.status) && Number.isInteger(one.line) && one.decision === null && /^\[(missing context|ordinary mistake)\] /.test(one.evidence));
  const failing = read.findings.some((one) => one.severity !== "MINOR" && one.status !== "fixed");
  console.log(name, good ? "form ok" : "FORM WRONG", ids.length, read.summary.slice(0, 5), failing === read.summary.startsWith("FAIL") ? "verdict fits" : "VERDICT DOES NOT FIT");
}
