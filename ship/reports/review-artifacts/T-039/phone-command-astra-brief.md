# The phone test command as a whole: SECOND round, after fix pass 1 (read this first)

- **The head is now `65d3780e`** (branch `agent/T-039-s4-4f-b-recovery`), your object `15400159..65d3780e`, above all the pass `b0c9cdb2..65d3780e`: S4.4f-a (`948e9058`: 901, 906, 908, 909, 913; `dfd71cfb` below it only moves code) and S4.4f-b (902 to 905, 907, 910 to 912). Texts: `pr-t039-s4-4f-a-body.md`, `pr-t039-s4-4f-b-body.md`. The findings of round 1: F-T-039-901 to 913 in `data/reviews/phone-command-astra-r1.json`, its checks in `phone-command-astra-r1/checks.mjs`; the brief of the pass: `s4-4f-brief.md`; D-428.
- **Judge first:** is each of the thirteen closed, tried by yourself? Then: what did the pass break? Then the rest of the brief below, as a sample.
- **The lesson of round 1:** the doubles were kinder than the real tools. For each double that you meet: what does the real tool do (adb, Android's shell and package manager, Docker, Metro), and would the test still be green?
- Known and coming next, not findings: F-T-039-1041 to 1045; `/bin/sh` is not Android's shell and `toybox nc` has not run on a real phone.
- After this round an open MAJOR goes to the user as a question; judge neither harder nor softer because of it.

---

# The phone test command as a whole (T-039: #204, S4.4a, S4.4b, S4.4e, S4.4c): one quality review before a person uses it

**Read-back first (D-283).** Answer five short lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

This is an ordinary quality review of our own development tool. One command on the computer starts LiveKit in Docker, our backend, the app's development server and the app on two Android phones that hang on USB; `--stop` brings everything back. **After your review and one run with the real Docker, a person uses it with their own two phones.**

- Head `b0c9cdb2` (`git rev-parse HEAD` shows the full number), checked out in your folder (branch `agent/T-039-s4-4c-more-tests`); packages installed, shared code built. **Your object is `15400159..b0c9cdb2`** without merges: the files `projects/yaarian/scripts/phone-*.ts`, `scripts/phone-test-livekit.sh`, their tests and one jest file; about 3,000 lines, more than half of them tests. Read the program as it is now, not commit by commit. `15400159` is #203 (the clean-up helpers), reviewed separately. The size is accepted. GitHub checks are stopped for a billing reason; not a finding.
- In the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only; tracked files with `git show origin/main:<path>`), folder `ship/reports/review-artifacts/T-039/`: what the command must do: `s4-3-brief.md`; the design `t039-s4-harness.md`, sections 3 (steps, ports) and 6 (privacy); the five texts: `data/pr204-body.md` in the main checkout, `pr-t039-s4-4a-body.md`, `pr-t039-s4-4b-body.md`, `pr-t039-s4-4e-body.md`, and `pr-t039-s4-4c-body.md`. `docs/review-protocol.md`. D-293, D-402, D-414, D-419, D-420 in `ship/decisions.md`.
- **Settled, not findings:** step 7 (watching and measuring) comes later and ends with an exit code other than 0; a fingerprint of each phone in the local note (D-402); one known breakage has no test because nobody could notice it (text of S4.4c); the tool never removes a container; F-T-039-841, 842, 863, 864.

## Judge
1. **Does it do what the person needs?** Follow each step as the person sees it, from the first start with nothing prepared to `--stop`; also a second run, a run after a crash, a run after the computer was restarted.
2. **Is anything touched that is not ours?** Processes with a reused number, containers and databases of the ordinary development stack, port mappings and app data on the phones that this run did not make, a LiveKit that somebody else started.
3. **Is anything left behind without being said?** Each step failing, Ctrl-C at each moment and twice, the terminal closed, the computer slow.
4. **Can the person always get out with what the screen says?** Every sentence that names a command: is it the right one, and does it work when typed?
5. **Privacy:** no phone serial, token, key, handle, address or home path on the screen, in the note, or in the Metro file beyond what the text admits.
6. **The order of locks, notes and processes** in `phone-test-livekit.sh`, `phone-test-guard.ts` and `phone-test-stop.ts`: two runs at once, two folders, an old note beside the lock in `/tmp`.
7. Do the doubles in the tests behave like the real tools where it matters? What must be looked at in the one run with the real Docker, and what can only be seen with real phones? A short list of each is welcome.

## Rules
- Severity and classes as in `docs/review-protocol.md`; BLOCKER and MAJOR need a named rule or a broken criterion AND a saved reproduction. First in every evidence text: `[missing context]` or `[ordinary mistake]`. IDs from the range in your prompt. For "status" use only: open, fixed, not-fixed, regressed.
- **Start no phone, `adb`, Docker, Metro or LiveKit.** Use stand-ins and small processes of your own, and end only those. Use lock and note paths of your own (`PHONE_TEST_LOCK_FILE`, `PHONE_TEST_OWNER_FILE`); leave no file in `/tmp`; never touch `projects/yaarian/data/phone-call-test.json`.
- Change no file in place; changed copies only in `data/<name>` at the root of your folder, test cache off or inside it. At most 2 workers, about a minute per run. Read economically.
- Commands: new scratch files with your write tool, full paths written out, short plain commands; no heredoc, no variable in a redirect, no program name in a variable, no `rm` or `mv`. If a plain command is blocked, that step ends and goes under "not verified"; report the code. Nobody uses `dcg allow-once`.
- No commit, push, fetch, install, `sudo`, or write outside this folder. Leave the files of others in `data/` unread and untouched (they hold results of other reviewers), and your own scratch until the orchestrator has copied it. No private data to any outside service. No memory files.
- Result as JSON: `{"summary","findings":[{"id","severity","class","status","file","line","title","evidence","test","decision": null}]}`. Finish with a short message: verdict, findings, what you ran, what you did not verify, and whether you would let a person use it.
