P = "data/k3r2o/k3/"
L = "data/k3r2o/logs/"
DS, DC = "src/staff/decisions.ts", "src/staff/decide.ts"


def build(f):
    tests = open("data/k3r2o/logs/b2-tests.log").read().split("Test Files")[-1].split("Start at")[0]
    tests = " ".join(("Test Files" + tests).split())
    return "t055-b2-opus-r1.json", (
        "PASS. T-055 b2 and migration 041, round 1 (full), fresh Opus, diff 6296d1a4..01803ec2 (the K3d1 and K3d2 part of it came with the merge b37b29b4 and was judged in its own reviews; here only what b2 adds). No BLOCKER, no MAJOR, three new MINOR (171 to 173). "
        "Checked: the kept and the present bio stand behind the bar only, also with control signs, a line 'Done.' and U+202E in them; a declined question about a friend shows no bio; the bio of a person who deleted the account is not shown and `e` is not offered; the log line names the account and the reader, never the text; the copy with the report stays. "
        "While the word is asked: another text stays and gives changed; emptied by the person or by another reader gives already; suspended or banned gives done; deleted gives no account. Two readers at once: 15 of 15 times one done, one already, one line. A write of the person at the same moment: the later text stayed 15 of 15 times. The person can write a new one, and others see the card without the emptied one. "
        "041: only the word empty_bio is new in both checks; the database takes it with an account alone and refuses it with nothing, with a report or with both. The old bio probe of b1: 26 of 26. "
        "Planted faults: 16, all loaded, 12 red, 4 green (173). "
        "Own test run at 01803ec2, one worker, src/staff, the lock scans, account-status and bio-opener: " + tests + "; typecheck 0, lint 0. No full backend run. "
        "The points of slice 1 are read at 8d9319ae."), [
        f("F-T-055-171", "MINOR", "open", DC, 216, "Suspended, then deleted by the person: 'Now the bio has other text.', which is not true",
          "[ordinary mistake] The bio is on the screen; while the word is asked the person is suspended and then deletes the account. The answer is 'It changed meanwhile. Nothing was done.' and 'Now the bio has other text.' The text is the same; the account was deleted. An active person who deletes is told rightly ('The person no longer has an account.'). "
          "Nothing is stored and nothing is shown that should not be. emptyBio does not tell a deleted account from another text, and stateNow looks at bio = '' only. Proposal: answer no_living_account where account_erasures has a row.",
          P + "own.probe.test.ts (B2 CHANGED, suspended, then deleted); " + L + "b2-own.log"),
        f("F-T-055-172", "MINOR", "open", DS, 264, "The question before a bio is emptied can name the old account, while the newer one is emptied",
          "[ordinary mistake] The report is open; the person registers anew under another name and writes the same text; the reader types e. The question says 'About:' with the old name and does not say that there is a newer account. Then the bio of the newer account is emptied, and only afterwards 'The decision is about the newer account of the person.' It is the right person and the text that was seen, so no wrong text is taken away. "
          "F-T-053-547 is the same for suspend, ban and lift, and is fixed there by a reading just before the question. The same at 8d9319ae. In the same function: the state of the last decision is not set back (F-T-053-550).",
          P + "more.probe.test.ts (EMPTY NAME); " + L + "b2-own.log"),
        f("F-T-055-173", "MINOR", "open", "src/staff/bio.test.ts", 119, "Four faults of `empty bio` that no test notices, three of them about a newer account",
          "[ordinary mistake] Loaded, and every test listed for them green: b2-bio-of-the-old-account (the report shows the bio of the old account as the one now), b2-logged-old-account (the log line names the old account although the newer one was emptied), b2-newer-unsaid (the question does not say that it is a newer account), b2-text-not-in-question (the question does not show the text that is emptied). The code is right in all four. One row through the menu, with a person who registered anew before the report is opened, would hold them.",
          P + "faults-b2.mjs; " + L + "b2-faults.log"),
        f("F-T-055-81", "MINOR", "fixed", "README.md", 432, "The migration can deadlock with a server that still runs, and the README says so only for older databases",
          "Fixed at f7566a07: the README says to stop the server for migrations from 040 on.", "README.md at 8d9319ae"),
        f("F-T-055-126", "MINOR", "fixed", "README.md", 432, "Rollback guidance misses the request lists that break after the first question",
          "Fixed at f7566a07: the README says never to start a server from before the bio on that database again, and why.", "README.md at 8d9319ae"),
        f("F-T-055-82", "MINOR", "open", "src/bio-opener.test.ts", 92, "Five faults that no test notices",
          "[ordinary mistake] Not done. src/bio-opener.test.ts and the migration tests have not changed between 6296d1a4 and 8d9319ae, although point 6 of k3e-brief.md names this one. The five planted again at 01803ec2, loaded: all their tests green.", P + "faults-b1.mjs; " + L + "b1-five.log"),
    ]
