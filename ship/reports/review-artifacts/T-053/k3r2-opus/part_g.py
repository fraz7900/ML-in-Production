P = "data/k3r2o/k3/"
L = "data/k3r2o/logs/"
A5 = "data/k3r2o/a5/a5.test.ts, logs/g-a5.log"
RD, DS, DC, SC = "src/staff/read.ts", "src/staff/decisions.ts", "src/staff/decide.ts", "src/staff/screens.ts"
def build(f):
    return "t053-k3g-opus-r2.json", (
        "PASS. T-053 K3f and K3g, round 2 (delta), fresh Opus, diff 8fa069b5..8d9319ae. The four MAJOR 571, 572, 574 and 576 are fixed in what they were about. 575, 546, 547 and 479 are fixed. "
        "Open and MINOR: 548 (not done but for the end), 550 (not for `empty bio`), 551, 468 and 491 (faults that no test notices), and one new, 621: the total of an empty page of `in force`. "
        "Point 13 of k3e-brief.md asks for one statement for a list and its total; 621 breaks that sentence. I set it as MINOR because nobody is shown wrongly and nothing can be decided on it; whoever reads the sentence by its letter comes to MAJOR, so please look at that grade. "
        "Astra's a5 unchanged but for the database name: 11 of 14; the three red rows (573 twice, 574 once) hook on a list of states and on SQL text that changed, and the promise behind each holds. "
        "Old probes now, flood, histories, terminal, sentences: 68 of 70; the two red rows are scripts of the older screen (one never types m, one counts a lock that is no longer taken). histories: 7645 comparisons, 0 wrong. "
        "A lift works for a bar from before the log, for a suspension that has run out and for a bar without a line after a lift: nothing is refused for ever. "
        "src/staff, src/safety, src/lock-sites, src/pair-lock, one worker: 42 files, 773 of 773; 68 lock sites, 0 violations; typecheck 0, lint 0. Planted faults: 42, all loaded, 31 red, 11 green (named under 551, 468, 491). "
        "T-055: F-T-055-81 and F-T-055-126 are fixed by the sentences in the README; F-T-055-82 is open, src/bio-opener.test.ts has not changed since 6296d1a4 (both files of T-055 are in t055-b2-opus-r1.json). No full backend run."), [
        f("F-T-053-571", "MAJOR", "fixed", DC, 238, "Preserve still commits after a second reader closes the report",
          "Fixed. Preserve carries `closed` and the UPDATE compares it in the same statement; closed meanwhile gives changed and stores nothing, in both directions. Close carries `preserved`. The fault preserve-closed-not-compared is red.", A5 + "; " + L + "g-faults.log"),
        f("F-T-053-572", "MAJOR", "fixed", DS, 296, "A pending suspension can change the reason on a deleted account without saying it was deleted",
          "Fixed. The deletion is said for suspend, ban and lift from the reading just before the question. A deletion after that reading gives changed.", A5),
        f("F-T-053-574", "MAJOR", "fixed", RD, 242, "One list can say zero in force and label an active account suspended",
          "Fixed. The rows of `in force`, their standing and the total come from one statement, and so does the list of open reports. In 60 readings beside another reader who bars and lifts, no active person was listed. The rows agree with the readings one by one (reports, block of a reporter, deletion) for lines of several accounts. What is left for an empty page is 621.",
          A5 + "; " + P + "own.probe.test.ts (574 ROWS, OWN, NOISE)"),
        f("F-T-053-576", "MAJOR", "fixed", DC, 102, "A pending lift removes a new ban with the same reason",
          "Fixed. The number of the bar's line in the staff log is read with the status and compared under the key; a new ban with the same reason gives changed. bar-not-compared is red. Bars without a line can still be lifted (three cases, each Done.).", A5 + "; " + P + "own.probe.test.ts (576 LIFTS)"),
        f("F-T-053-575", "MINOR", "fixed", DS, 210, "A report can close with a note displayed as no text", "Fixed: judged as framed judges it.", A5),
        f("F-T-053-546", "MINOR", "fixed", RD, 104, "With three accounts of one phone an older friendship is told instead of the last one",
          "Fixed: ordered by the real end. histories.probe.test.ts: 7645 comparisons, 0 wrong. ship-closings-first is red.", P + "histories.probe.test.ts; " + L + "g-old.log"),
        f("F-T-053-547", "MINOR", "fixed", DS, 298, "The confirmation shows the old name when the person has registered anew under another one",
          "Fixed for suspend, ban and lift: the name comes from the reading just before the question. For `empty bio` see t055-b2-opus-r1.json.", P + "now.probe.test.ts; " + L + "g-old.log"),
        f("F-T-053-548", "MINOR", "open", DS, 151, "After 'It changed meanwhile' the screen does not say what changed",
          "[ordinary mistake] Done: the end stands on the confirmation. Not done: what is different. Seen at 8d9319ae: preserve refused because the report was closed says 'Now the report is not preserved.'; another reason says 'Now the person is suspended.'; a new ban says 'Now the person is banned.' - each time what the reader knew already. "
          "Point 4 of k3e-brief.md asks for reason, end, preserved and closed. Nothing wrong is stored. stateNow reads neither reason nor end, and for a report the view has both words but only one is said. Proposal: say reason and end, both report words, and 'It is a new ban' where the number of the line differs.",
          P + "own.probe.test.ts (548); " + L + "g-own.log"),
        f("F-T-053-550", "MINOR", "open", DS, 266, "Ctrl-C at the confirmation of a second decision says 'The last decision was done.'",
          "[ordinary mistake] Fixed for close, preserve, suspend, ban and lift. Not for `empty bio`: emptyFrom never sets idle. After a preserve that was done, the state while 'Type empty' is asked is still done, so Ctrl-C there prints 'The last decision was done.' although the bio is not emptied. One line at the top of emptyFrom, or once in decideOnReport.",
          P + "own.probe.test.ts (550); " + L + "g-own.log"),
        f("F-T-053-551", "MINOR", "open", "src/staff/k3g-closings.test.ts", 1, "Several repairs of this slice are held by no test", "[ordinary mistake] Better: suspend and close carry the expected state, never-tracked, close-tracked-as-not-done, changed-no-state and the deletion are held now. Planted at 8d9319ae, loaded, and all tests listed for them green: expected-no-until (the end is not compared), confirm-never-newer, newer-unsaid-in-bar, lift-newer-unsaid and end-unsaid-in-bar (lines of the confirmation), ship-latest-end, unsure-lost (menu.ts: 'It is not known whether it was done.' is not kept), and bar-is-any-line. The last is the one to hold first: with the FIRST line of a bar read in place of the newest, somebody barred a second time could not be lifted from the menu (always 'changed'; this consequence is from reading), and no test says so. The code is right today.", P + "faults-r2.mjs; " + L + "g-faults.log"),
        f("F-T-053-468", "MINOR", "open", "src/staff/k3g-closings.test.ts", 39, "Almost no sentence of the screens is held by a test", "Mostly done: of the ten sentences planted again eight turn a test red. Still green in screens.ts: unknown-block-is-no (not known is told as no) and own-line-hidden (the line that says that it is the reader's own account).", P + "faults-r2.mjs; " + L + "g-faults.log"),
        f("F-T-053-479", "MINOR", "fixed", DS, 111, "A ban is offered with the reason review, and the person then reads that they broke the rules",
          "Fixed: review is offered for a suspension only, 4 at a ban does nothing, and the words that the person reads stand beside each reason. ban-review-offered is red.", P + "sentences.probe.test.ts (BAN FOR REVIEW); " + L + "g-old.log"),
        f("F-T-053-491", "MINOR", "open", "src/staff/lift-and-end.test.ts", 1, "No test sees the end judged before the log line is written", "Not done: with the clock looked at before writeStaffLog in place of after it, decide, lift-and-end and all nine newer files stay green. The code is right.", P + "faults-r2.mjs (end-before-log); " + L + "g-faults.log"),
        f("F-T-053-621", "MINOR", "open", RD, 275, "An empty page of `in force` takes its total from a second statement: 'In force now: 1' with nobody under it",
          "[ordinary mistake] When the one statement gives no row, the total is counted by another one. Somebody barred between the two gives total 1 with an empty list; the screen is only 'In force now: 1. Page 1.' Shown once with a hook between the two statements, and by itself in 4 and 7 of 60 readings beside a reader who bars and lifts; every one had an empty list. "
          "The next reading is right, and no line can be chosen, so nothing wrong can be decided. It is the rest of 574 (k3e-brief.md point 13). Proposal: take the total in the same statement also for no rows, for example FROM tot LEFT JOIN chosen ON true.",
          P + "own.probe.test.ts (574 EMPTY PAGE, 574 NOISE); " + L + "g-574.log"),
    ]
