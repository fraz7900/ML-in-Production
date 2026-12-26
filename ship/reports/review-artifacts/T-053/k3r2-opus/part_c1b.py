P = "data/k3r2o/c1b/"
L = "data/k3r2o/logs/c1b-old.log"
R, C, T = "src/auth/replace.ts", "src/staff/codes.ts", "src/staff/k3c1b.test.ts"
def build(f):
    tests = open("data/k3r2o/logs/c1b-tests.log").read().split("Test Files")[-1].split("Start at")[0]
    tests = " ".join(("Test Files" + tests).split())
    return "t053-k3c1b-opus-r2.json", (
        "PASS. T-053 K3c1b, round 2 (delta), fresh Opus, diff d4c1ef37..8fbfe94f. The BLOCKER 531 and the MAJOR 532 are fixed: the reproductions of round 1 "
        "are green unchanged at the new head. 533 to 536 are fixed. Two new MINOR. Checked beyond the builder: the 20 pairs of 14 rounds with real locks (0 deadlocks, no "
        "line with two living accounts); a block over HTTP racing with the use of an older code in 12 rounds (never lost); the newest account suspended, deleted by its person and lifted "
        "(403 until the lift, then joined with its block); every kind of refused code over HTTP (one answer, 1.9 to 5.1 ms); no code, hash or account id in 284 log lines; "
        "a closing while the server is down (the call ends 3.0 s after the start). 10 planted faults, all loaded, 8 red. Own test run at this head, one worker: " + tests +
        "; typecheck and lint: see data/k3r2o/logs/c1b-typecheck.log and c1b-lint.log. No full backend run."), [
        f("F-T-053-531", "BLOCKER", "fixed", R, 137, "An older code of the line brings a person back past the blocks and the call restriction of their newest account",
          "Fixed. older-code.probe.test.ts unchanged: with the older code account 3 has 2 blocks and the restriction, and all four looks and requests answer 404, as with the new code. The key of the newest account is taken after that of the named one, ascending; "
          "a successor that is closed, or blocks somebody, under that key is seen; suspended, banned and living give 403 and keep the code.", P + "older-code.probe.test.ts, own.probe.test.ts (BLOCKRACE, DELETEDBARRED), pairs.probe.test.ts; " + L),
        f("F-T-053-532", "MAJOR", "fixed", C, 93, "closeForPerson during a call or a ring: the other person is told nothing",
          "Fixed. call-end.probe.test.ts unchanged: in all four cases the other person hears one event 32 to 46 ms after the closing (block 27 to 44 ms, suspension 40 to 85 ms). With the server down the call stays live and ends 3.0 s after the start, as after a suspension.",
          P + "call-end.probe.test.ts, own.probe.test.ts (DOWN); " + L),
        f("F-T-053-533", "MINOR", "fixed", T, 252, "Three things of closeForPerson are held by no test: the 30 days, the call, and unsure",
          "Fixed: a test for each. close-waits-for-the-call turns four rows red. I did not plant the year and unsure again.", "data/k3r2o/logs/c1b-faults.log"),
        f("F-T-053-534", "MINOR", "fixed", C, 51, "The staff person reads still_living where the newest account of the line is suspended or banned",
          "Fixed: barred by either id.", P + "outside.probe.test.ts (NEWEST OF THE LINE SUSPENDED); " + L),
        f("F-T-053-535", "MINOR", "fixed", R, 142, "Two linked codes at the same moment can give an answer that misleads",
          "Fixed: two codes on one phone join 14 of 14; codes for two accounts of one line give 403, never 409. The same gap with an ordinary code is F-T-053-661.", P + "pairs.probe.test.ts; " + L),
        f("F-T-053-536", "MINOR", "fixed", "README.md", 66, "With INVITATION_REQUIRED off, a linked code is silently ignored and nothing is carried over",
          "Fixed by the sentence in the README that D-547 asks for.", "README.md, section Invitation codes"),
        f("F-T-053-661", "MINOR", "open", R, 182, "A linked code gives 409 of a taken handle when the same phone registers with an ordinary code meanwhile",
          "[ordinary mistake] The registration with the linked code waits for the key of the old account; the same phone registers with a plain code; then the first gets 409 conflict, which the app reads as a handle that is taken, although the phone has its account. "
          "insertAccount fails on the hash of the phone, and succeed() asks only whether the line has a living account. The plain path (line 108) looks at the phone again and begins anew. The linked code is not used up. Sent again, it is not read, because the phone has an account now: "
          "the person has an account outside the old line, without its blocks. That needs two good codes, and whoever has a plain code can do the same on purpose, so nothing new is opened. The 409 was there before K3c1b. Proposal: in succeed(), or in rejoin after it, look at the phone and Restart.",
          P + "own.probe.test.ts (SAMEPHONE); " + L),
        f("F-T-053-662", "MINOR", "open", T, 242, "No test notices when the closing does not wake the running server",
          "[ordinary mistake] With the word `decided` taken out of sayEnded, k3c1b.test.ts and codes.test.ts stay green (32 of 32): the timer of 3 s ends the call and the poll waits 10 s. The same gap as F-T-053-602, here shown by a fault that was loaded. The code is right today (32 to 46 ms measured). "
          "Proposal: expect the event well before MUST_END_INTERVAL_MS, or stop the timer in that test.", P + "faults.mjs (decided-unsaid); data/k3r2o/logs/c1b-faults.log"),
    ]
