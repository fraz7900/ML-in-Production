# T-039 S4.4a: the last gaps of the phone test command, before a person uses it with real phones

**Read-back first (D-283).** Answer five short lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know) and your plan in at most ten lines; then STOP until the orchestrator replies.

- **Base:** new branch `agent/T-039-s4-4a-last-gaps` from `75fe23e870caeb9d94edaef5200aeded428e638f` (#204, passed its second review), in the folder named in your prompt; packages installed, shared code built. No fetch. A blocked git command: report the code and WAIT.
- **Read in the main checkout** `/home/fraz79/projects/paseo-trial-repo` (read only): `ship/reports/review-artifacts/T-039/`: `s4-3-brief.md` (what the command must do), `t039-s4-harness.md` sections 3 and 6, `s4-3b-fix2-brief.md` (what the last pass did); the findings F-T-039-894 and 921 to 927 in `data/reviews/pr204-opus-r2.json` with the reviewer's scripts and stand-ins in `pr204-opus-r2/` (`crash-table.mts`, `probe.mts`, `extra.mts`, `mutate.mjs`, `fake-*`); 726 in `data/reviews/pr203-opus-r1.json`, 746 in `data/reviews/pr203-astra-r1.json`; D-399, D-402, D-406 in `ship/decisions.md`.

## What it is for
One command on the computer starts everything for the test in which two real Android phones hear each other, and `--stop` brings computer and phones back after anything that went wrong. It passed its review; these are the gaps that were left. **After this slice a person can use it with real phones.**

## Build (tests first), in this order
1. **921, 922:** the start of LiveKit. If the tool dies while the script is still starting, `--stop` must not say "done" while LiveKit comes up afterwards; a LiveKit that somebody else started is never stopped. Suggestion: the note holds the number and start time of the start script too; `--stop` ends that script first (its own group), then asks for the state, then stops. Say in your plan if you see a simpler way.
2. **923:** two runs started at the same moment: the refused one never writes over the note of the other. The note is taken with an exclusive create or an equal means.
3. **925, 926:** no dead end: each of the four situations shows the way out; one failed write of the note is tried again before it blocks the next run.
4. **924:** each failure is blamed on its own step and says what to do; port 8081 in use, Postgres or Redis not listening.
5. **726, 746:** the text filter: nothing private reaches the screen or a file: addresses, tokens, keys, serials and handles in the forms that adb, Docker, Metro and the backend really print. Rather remove too much than too little; list in the text what it does not catch.
6. **927, 894:** each of the breakages that stayed green turns a test red; say which you left out and why.

## Limits
- About 380 lines with tests; past 430 tell me first and propose a cut (then 5 becomes its own slice). Files stay under 450 lines each.
- Only `projects/yaarian/scripts/phone-*.ts`, `scripts/phone-test-livekit.sh` if point 1 needs it, their tests, and the jest file in `apps/mobile/__tests__/`. No app, no server, no `packages/shared`, no `package.json`.
- **Not here:** step 7 (watching and measuring), 841, 842, 863, 864.
- **Start no phone, `adb`, Docker, Metro or LiveKit;** doubles and small processes of your own. Never touch `projects/yaarian/data/phone-call-test.json`; use temporary paths. End only processes that you started.
- Checks: the script tests, the jest file, typecheck, the scripts' type check, lint, `bash scripts/check.sh`; at most 2 workers. The reviewer's `crash-table.mts` adapted in your scratch, run at the end: 24 endings, nothing left.
- WIP commits stay local; push once, when all is green; no pull request (GitHub checks are stopped for a billing reason); text into `data/pr-t039-s4-4a-body.md`, without results of reviews.
- Commands (D-331): write tool for files, full paths, short plain commands; no heredoc, no variable in a redirect, no program name in a variable, no `rm` or `mv`; scratch only in `data/<name>` at the root of the folder, cleaned at the end with `agent-scratch-clean`. A blocked command is reported. Nobody uses `dcg allow-once`. No install, no `shipctl`, no memory files. Nobody pushes to `main`, force-pushes or deletes it.

Finish with a short message: head, lines, what each test proves, the 24 endings, open points.
