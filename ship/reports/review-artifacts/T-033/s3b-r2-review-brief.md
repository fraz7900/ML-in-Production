# T-033 S3b (a phone that sleeps or is offline must not lose its sign-in): fresh review at 90e52064

**Read-back first (D-283).** Answer five lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

- Head `90e520645f79d86721eadb5b87a80b083f34c5cb`, checked out, packages installed, shared code built. **Your object is `825d2610..90e52064`** (about 1,450 changed lines, about 130 of them in the app, the rest tests). 825d2610 is the final head of PR #200, which passed both reviews. No pull request yet: GitHub checks are stopped for a billing reason; not a finding.
- In the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only; tracked files with `git show origin/main:<path>`): `docs/review-protocol.md`; **D-330, D-335, D-336**, D-289, D-294 in `ship/decisions.md`; the briefs `s3b-brief.md` and `s3b-fix1-brief.md` and the text `pr-t033-s3b-body.md` in `ship/reports/review-artifacts/T-033/`; the first review (fresh Opus, PASS at 6b15c4a3) `data/reviews/t033-s3b-opus-r1.json` (F-T-033-361 to 365) with its tests `ship/reports/review-artifacts/T-033/s3b-opus-r1.test.ts`.

## The rule now
A renewal may be tried when either the elapsed clock or the phone's date says the limit is over. The limit is one hour after a success or a 4xx, one minute after no useful answer (no network, time-out, 5xx, unreadable 200). After no useful answer the app checks again by itself when the minute is over (one pending check), as long as it runs, somebody is signed in and fewer than 20 days are left. The socket opening and a return to the foreground are triggers too. There is no account recovery, so a missed last renewal loses the account.

## Judge
1. **Can a person in ordinary use still lose the account** because no renewal was tried in time? Sleep, offline start, a date that is wrong or changes, short visits, a server that is down for hours. Include the rules themselves (D-330, D-335, D-336), not only the code.
2. **Too many attempts:** flapping network or socket, jumping dates, a server with 5xx or 429, several triggers at once. Never two at a time; the server allows 10 a minute. Is a 429 that is answered with "wait an hour" and no own check safe near the end of the 30 days?
3. **The pending check:** cancelled at success, 4xx, sign-out, rejection, new session, new load? Can an old one send with a new person's token, or keep a session alive that was signed out? What happens with it in the background and after a wake-up?
4. **A wrong 401** (proxy, captive portal): can the new, more frequent attempts sign a person out who would have stayed signed in before?
5. `load()` that rejects: every caller, the storage error screen, "Try again".
6. **Existing tests that were changed** (245, J1, the ones that now answer 429, the wiring test in `pr200-approot.test.ts`): do they still hold what they held? Do the new tests fail when their line is taken out (samples)?
7. Is the text of the pull request true?

Size is accepted. F-T-033-208 is backlog.

## Rules
- Severity and classes as in `docs/review-protocol.md`; BLOCKER and MAJOR need a named rule or a broken criterion AND a saved reproduction. First in every evidence text: `[missing context]` or `[ordinary mistake]`. IDs from the range in your prompt.
- Change no file in place; mutations only on copies in this folder's git-ignored `data/`. At most 2 workers, about a minute per run.
- **So that the guard dcg can judge your commands (D-331):** new scratch files with your write tool, full paths, short plain commands; no heredoc, no variable in a redirect, no program name in a variable. If a plain command is blocked, that step ends and goes under "not verified"; report the code. Nobody uses `dcg allow-once`.
- No commit, push, fetch, install, `sudo`, deletion outside your own scratch, or write outside this folder. Leave the data of earlier reviewers alone; do not look at the other reviewer's results. No private data to any outside service.
- Result as JSON: `{"summary","findings":[{"id","severity","class","status","file","line","title","evidence","test","decision": null}]}`. Finish with a short message: verdict, findings, what you ran, what you did not verify.
