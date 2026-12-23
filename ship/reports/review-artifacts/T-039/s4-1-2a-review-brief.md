# The phone screens as a whole (T-039 S4.1, S4.2a, S4.2b, S4.2c, S4.2d): SECOND round (read this first)

- **The head is now `34b097c3`** (branch `agent/T-039-s4-2d-tests`; `git rev-parse HEAD` shows the full number). **One object and one result: `bcad6ac3..34b097c3`**, the test screen as it is now, about 1,700 lines, more than half of them tests. Read the program as it is, not commit by commit. New since round 1: S4.2b, what the screen reports to the computer (`ca5c53a4..36c7f5ff`, not reviewed by anybody yet), the repairs S4.2c (`..1744068e`) and the tests S4.2d (`..34b097c3`). Texts: `pr-t039-s4-2b-body.md`, `pr-t039-s4-2c-body.md`, `pr-t039-s4-2d-body.md` beside this file.
- **Round 1:** F-T-039-1081 to 1086 and 1141 to 1144 (`data/reviews/s4-1-astra-r1.json`, `s4-2a-astra-r1.json`), 1061 to 1064 and 1121 to 1125 (`s4-1-opus-r1.json`, `s4-2a-opus-r1.json`), with their tests in `s4-1-2a-astra-r1/` and `s4-1-2a-opus-r1/`. D-429, D-435.
- **Judge first:** is each of them closed, tried by yourself? Then the report to the computer against the locked format (`t039-s4-line-format.md` with its clarification): exactly these lines, at the right moment, nothing private in them, a reading that hangs or throws never disturbs the call. Then: what did the pass break? Then the points of the brief below, as a sample.
- **The author's choices to check:** a read of the consent is given up after 2.5 s; pairing stops at the second refusal in a row, not at the first; three existing tests were changed (named in the text of S4.2c).
- **The lesson of round 1:** fakes that are kinder than the real thing (the room always had the other person in it; a lost answer came back as an error at once). Ask that at each fake.
- **Last question: the table of words and taps** in the text of S4.2c goes to the person as their instructions. Is every line right against the code, in the first run and in the second?
- Known, not findings: an existing account and a server fault show the same sentence; nothing has run on a real phone; the app in the background, the kept room and track, and the line of the Start tap have no test.
- After this round an open MAJOR goes to the user as a question; judge neither harder nor softer because of it.

---

# T-039 S4.1 and S4.2a: the app's test screen for two real phones (pairing, and the call): first review

**Read-back first (D-283).** Answer five short lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then go on or stop as your prompt says.

**What it is for:** two real Android phones hear each other in a call before calls are switched on for any user. After your review a person uses it with their own two phones. It exists only in a development build that the computer's phone test command serves with one variable set.

- Head `ca5c53a4` (`git rev-parse HEAD` shows the full number), checked out in your folder without a branch; packages installed, shared code built. **Two objects, one result each: A = `bcad6ac3..1a6da150` (S4.1: entry and pairing, about 600 lines, half of them tests); B = `1a6da150..ca5c53a4` (S4.2a: the call, about 500 lines).** `bcad6ac3` puts all finished slices together; it is not under review. No pull request yet (GitHub checks are stopped for a billing reason; not a finding). The size is accepted.
- In the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only; tracked files with `git show origin/main:<path>`), folder `ship/reports/review-artifacts/T-039/`: the design `t039-s4-harness.md` (sections 0 to 2 and 6; older than some of today's code); the briefs `s4-1-brief.md`, `s4-2-brief.md`; the texts `pr-t039-s4-1-body.md`, `pr-t039-s4-2a-body.md`. D-004, D-265, D-272, D-280, D-293, D-342, D-425, D-427 in `ship/decisions.md`; `PROJECT.md` (product rules), `docs/threat-model.md`, `docs/review-protocol.md`.
- **Settled, not findings:** the statistics, the reading line, an early stop on a refusal that cannot get better, and tests of the status line come with S4.2b; `callRuntimeFor` has an option `captureEnabled` whose default stays `false` (D-427); no check of each join by the server in this test (D-004, D-293); nothing has run on a real phone.

## Judge
1. **Can any of this reach a user?** The release bundle; `src/` or `App.tsx` reaching `dev/`; a development build without the variable; `captureEnabled` passed by anybody else; `AppRoot` with its default screens exactly as before (sign-in, renewal, sign-out, all states).
2. **Does the microphone record only when it should, and does it really stop:** at End from either side, Decline, Cancel, a lost connection, Block, sign-out, leaving the screen, an app that is closed or in the background, a second call after the first?
3. **Nothing accepts a call but the person's tap,** and nobody is called without the server saying that both allow it.
4. **Pairing:** two phones at the same moment, one much later, lost replies and events, the app closed in the middle, an old sign-in, two others in the database. Can it end with only one phone thinking it is ready? Does any step hammer the server (its limits: 30 searches a minute)?
5. **The person with a phone in each hand:** is every sentence true and clear, is there always a next step, is End always reachable? Go through the table of words and taps in the text against the code.
6. **Privacy:** no handle, id, address or token on the screen or in a log.
7. What will probably go wrong on the first real phone (permission, audio within 2 seconds, `http` and `ws` to 127.0.0.1 in the installed development build, the lock screen, the ear sensor)? A short ordered list with what the person would see and what we should look at.
8. Tests: samples of breakages. Are the texts true?

## Rules
- Severity and classes as in `docs/review-protocol.md`; BLOCKER and MAJOR need a named rule or a broken criterion AND a saved reproduction. First in every evidence text: `[missing context]` or `[ordinary mistake]`. IDs from the range in your prompt. For "status" use only: open, fixed, not-fixed, regressed.
- Change no file in place; changed copies only in `data/<name>` at the root of your folder, test cache off or inside it. At most 2 workers, about a minute per run, independent parts side by side. No phone, `adb`, Gradle; start, stop or change no container (the ordinary local stack is running).
- Commands: new scratch files with your write tool, full paths written out, short plain commands; no heredoc, no variable in a redirect, no program name in a variable, no `rm` or `mv`. A blocked command ends that step and goes under "not verified"; report the code. Nobody uses `dcg allow-once`.
- No commit, push, fetch, install, `sudo`, or write outside this folder. Leave the files of others in `data/` alone, and your own scratch until the orchestrator has copied it. No private data to any outside service. No memory files.
- Result as JSON, one file for A and one for B: `{"summary","findings":[{"id","severity","class","status","file","line","title","evidence","test","decision": null}]}`; write them early and complete them as you go. Finish with a short message: a verdict for A and for B, findings, what you ran, what you did not verify, and whether you would let a person try it tomorrow with two phones.
