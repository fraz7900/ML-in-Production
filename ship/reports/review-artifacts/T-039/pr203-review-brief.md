# #203 (T-039 S4.3a, computer side of the phone test: clean-up and backend options): first review

**Read-back first (D-283).** Answer five short lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

- Head `d7419d23276c283e32f8133ad32ee2e00430ec03`, checked out in your folder (branch `agent/T-039-s4-3a-cleanup`); packages installed, shared code built. **Your object is `origin/main...HEAD`** (`50b8f35e`): four files, 362 added lines, 169 of them tests. Development tools only; nothing of it is in the app or the server. GitHub checks are stopped for a billing reason; not a finding.
- In the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only; tracked files with `git show origin/main:<path>`), folder `ship/reports/review-artifacts/T-039/`: the design `t039-s4-harness.md`, sections 0, 1, 3 ("What the command does"), 5, 6; the brief `s4-3-brief.md`; the text (`gh pr view 203 --json body --jq .body`, or `data/pr203-body.md` in the main checkout). D-293, D-294, D-297 in `ship/decisions.md`; `docs/review-protocol.md`.
- The next pull request, #204 (`93c1fc02`, the command that a person runs), uses these functions: `git show 93c1fc02:projects/yaarian/scripts/<file>`. It is reviewed afterwards; look at it only to see how these functions are used.

## What it is for
One command starts a backend, a LiveKit and more for a test with two real phones, and must leave **nothing** behind and touch **nothing that is not its own** when it ends, fails, is interrupted, or is run again after a crash. It works on a computer on which other agents' servers, databases and containers run.

## Judge
1. **Never something foreign:** `dropIsolatedDatabase` (name, connection, a database that somebody uses), `isSameProcess` (a process number used again, `/proc` fields, a name with brackets or spaces, a process that belongs to somebody else), the note read from disk (missing, half written, changed by hand, of another version, fields of the wrong type).
2. **Nothing left behind:** the order of the clean-up; a step that fails, hangs or is added while the clean-up runs; a second call during and after the first; an interruption between "planned" and "started" (`onDatabasePlanned`, `onProcessStarted`); an exception in one of these hooks: is the child or the database then lost?
3. **`e2e-backend.ts` for the tests that use it today:** every default value and the order of steps as before; the existing users (`e2e-m1*`, `e2e-media*`); the environment handed to the child.
4. **`sanitizeText`:** what a line of LiveKit, Metro, the backend or `adb` can hold (keys, tokens, addresses of the home network incl. IPv6, handles, phone serial numbers, Bluetooth names, home paths): what still gets through, and does it matter for a file that stays on this computer (section 6 of the design)? Does it damage lines that are needed?
5. **Rights of the files** (0600), also when the file exists already with other rights; the folder.
6. Do the tests fail when their line is taken out (samples)? CI does not run `scripts/*.test.ts` (known, backlog); is the one test that CI does run (`phoneTestCleanup.test.ts`) worth something? Is the text true?

## Rules
- Severity and classes as in `docs/review-protocol.md`; BLOCKER and MAJOR need a named rule or a broken criterion AND a saved reproduction. First in every evidence text: `[missing context]` or `[ordinary mistake]`. IDs from the range in your prompt. For "status" use only: open, fixed, not-fixed, regressed.
- Change no file in place; changed copies only in this folder's git-ignored `data/`. At most 2 workers, about a minute per run. No phone, `adb`, Docker or LiveKit start. On the shared local Postgres create and drop only databases whose name you made yourself in this review (`yaarian_e2e_` + 24 hex digits), and end no process that you did not start.
- Commands as in D-331: new scratch files with your write tool, full paths written out, short plain commands; no heredoc, no variable in a redirect, no program name in a variable, no `rm` or `mv`. If a plain command is blocked, that step ends and goes under "not verified"; report the code. Nobody uses `dcg allow-once`.
- No commit, push, fetch, install, `sudo`, or write outside this folder. Leave the data of earlier agents alone, and your own scratch until the orchestrator has copied it. No private data to any outside service. No `.ai-handoff.md`, mem0 or memory files.
- Result as JSON: `{"summary","findings":[{"id","severity","class","status","file","line","title","evidence","test","decision": null}]}`. Finish with a short message: verdict, findings, what you ran, what you did not verify.
