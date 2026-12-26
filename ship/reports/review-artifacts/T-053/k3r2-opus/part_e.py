P = "data/k3r2o/k3/"
L = "data/k3r2o/logs/"
A5 = "data/k3r2o/a5/a5.test.ts, logs/g-a5.log"
M, T, DS = "src/staff/menu.ts", "src/staff/terminal.ts", "src/staff/decisions.ts"
def build(f):
    tests = open("data/k3r2o/logs/e-tests.log").read().split("Test Files")[-1].split("Start at")[0]
    tests = " ".join(("Test Files" + tests).split())
    return "t053-k3e-opus-r2.json", (
        "FAIL, for one point: 573 is still open as MAJOR. T-053 K3e, round 2 (delta), fresh Opus, diff d4c1ef37..8fa069b5 (the merge of 01803ec2 in it is judged in t055-b2-opus-r1.json). The MAJOR 556 and 577 are fixed; 557, 558, 559 and 549 too. "
        "573 is kept over the first failed readings, and lost at the next one: the known outcome is dropped when the reader tries again while the database is still away. Point 8 of k3e-brief.md says 'through every failed reading ... until a reading worked and was shown'. It is a small repair. "
        "465 is open for a window that becomes narrow while the word is asked. Two new MINOR: 622 (letters typed before Ctrl-Z count but are not shown after fg) and 623 (whoever declines one report of a line with m does not get to the later ones). "
        "menu.ts and terminal.ts are the same at 8d9319ae, so everything open here is open there too. Faults planted at 8d9319ae in these two files and in the narrow guard: 6, all loaded, 5 red, green: unsure-lost. "
        "Own test run at 8fa069b5, one worker, src/staff and the lock scans: " + tests + "; typecheck 0, lint 0. No full backend run."), [
        f("F-T-053-573", "MAJOR", "open", M, 31, "A sustained database outage drops both confirmed and uncertain decision notices",
          "[ordinary mistake] Fixed for the first failed readings: 'Done. Only the report could not be shown. It could not be read. Nothing is shown.' stands on the main menu. But runMenu empties the notice when anything is typed, and reports() and bars() know only their own. The database goes away with the COMMIT of a ban; the reader types 1 (or 2) once more while it is still away: "
          "the menu then says only 'It could not be read. Nothing is shown.' For unsure the words 'It is not known whether it was done ... Look again in a minute.' are gone in the same way, although that very try was the look that they ask for. 4 of 4 rows. The reader has seen the outcome once, and the ledger is right; what breaks is point 8 of the brief: it stays through every failed reading, also back in the list, until a reading worked and was shown. "
          "Beside it: menu.ts recognises what is to be kept by the sentence, and with the unsure sentence taken out no test is red (unsure-lost). Proposal: keep what is known of the last decision in the session, and empty it only where a list or a report was printed.",
          P + "more.probe.test.ts (573 LONG, four rows); " + L + "e-probes.log; the first failure: " + A5),
        f("F-T-053-556", "MAJOR", "fixed", M, 81, "m reaches only the first two reports of a flood line",
          "Fixed. Lines of 2, 3 and 5 are gone through in order. Twelve reports, one closed by the reader, one closed by another, one deleted and one added on the way: every report that was still open was shown, with 'n of m'. m-to-and-fro is red. See 623 for a reader who declines one.", P + "flood.probe.test.ts, own.probe.test.ts (556 TWELVE); " + L + "e-probes.log"),
        f("F-T-053-577", "MAJOR", "fixed", M, 123, "More reports assumes the reader already answered yes even when no question was asked",
          "Fixed. Every report that m opens goes through the same question, and declining writes its own line. m-asks-nothing is red.", A5 + "; " + P + "more.probe.test.ts (DECLINED)"),
        f("F-T-053-557", "MINOR", "fixed", M, 120, "After a decision and m, 'Done.' stands under the next report", "Fixed. m-notice-stays is red.", P + "flood.probe.test.ts; " + L + "e-probes.log"),
        f("F-T-053-558", "MINOR", "fixed", M, 114, "m at a report without others leaves the report", "Fixed: it asks again, as for an unknown word.", P + "flood.probe.test.ts; " + L + "e-probes.log"),
        f("F-T-053-559", "MINOR", "fixed", M, 39, "After the only line of the last page is closed, an empty page 2 stands there", "Fixed for both lists. page-stays is red.", P + "flood.probe.test.ts; " + L + "e-probes.log"),
        f("F-T-053-465", "MINOR", "open", DS, 127, "In a window under 24 columns a person's words can begin a line without the bar",
          "[missing context] Fixed where the window is narrow already: no decision is offered, and a confirmation shows only the wish for a wider window. Open: the width is looked at before the question is printed and not after the word is typed. The confirmation stands at 80 columns, the window becomes 18 wide, the reader types suspend: Done. Point 3 of the brief: 'This also holds if the window becomes narrow while a confirmation is open.' "
          "Look at the width once more after the answer, and do nothing when it is too narrow.", P + "own.probe.test.ts (465 NARROW AT THE WORD); " + L + "e-probes.log"),
        f("F-T-053-549", "MINOR", "fixed", T, 40, "Ctrl-Z leaves the report on the screen, and the text says wrongly that nothing can be done",
          "Fixed. In tmux: nothing of the report is left while the command is stopped, also the second time, and after fg the report stands as before. See 622 for a question that was open.", P + "terminal.probe.test.ts, fg.probe.test.ts (FG REPORT); " + L + "fg.log"),
        f("F-T-053-622", "MINOR", "open", T, 45, "Letters typed before Ctrl-Z are not shown after fg, but they count",
          "[ordinary mistake] At 'Type suspend to do it' the reader types suspend without Enter, then Ctrl-Z, then fg. The question stands there with nothing after it; Enter alone suspends the person. The listener writes the prompt again, but node:readline still holds the line. The reader did type the word, so it is small; but an empty question that acts is what the typed word is there to prevent. "
          "Also, only the last block printed is drawn again: at a confirmation the report above it is gone. Proposal: after SIGCONT empty the line (reader.write(null, { ctrl: true, name: 'u' })), or draw it with reader.prompt(true).", P + "fg.probe.test.ts (FG CONFIRMATION); " + L + "fg.log"),
        f("F-T-053-623", "MINOR", "open", M, 124, "Whoever declines one report of a line with m does not get to the later ones",
          "[missing context] Three reports of one person whom the reader knows. Yes to the first, m, no to the second: back in the list. Opening the line again starts at the first, and m asks about the second again. The third is reached only by reading the second, or by closing the first two. Point 1 says that m goes through all of them. Proposal: after 'Not read.' go on to the next report of the line, or stay at the one before with m offered.",
          P + "more.probe.test.ts (DECLINED); " + L + "e-probes.log"),
    ]
