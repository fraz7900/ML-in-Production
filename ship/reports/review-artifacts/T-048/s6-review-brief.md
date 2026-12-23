# T-048 S6 (whoever has no sign-in is no longer shown to strangers): first review

**Read-back first (D-283).** Answer five short lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

- The head named in your prompt is checked out in your folder; packages installed, shared code built. **Your object is `ad974aec..<head>`** (about 300 changed lines, a quarter of them code and README). `ad974aec` is S4b, which has passed both reviews. Reviewed as CRITICAL (sign-ins, who sees whom). No pull request yet (GitHub checks are stopped for a billing reason; not a finding).
- In the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only; tracked files with `git show origin/main:<path>`), folder `ship/reports/review-artifacts/T-048/`: the design `design.md` (revision 3), section 5 (all of it), 4.2 and 9 (S6); the brief `s6-brief.md`; the text of the slice (path in your prompt). The small points that it closes: F-T-048-51, 52 (`data/reviews/t048-s1-opus-*.json` or `-astra-*`), 201, 202, 221, 222 (`t048-s4*-*.json`). D-345, D-349, D-350, D-374, **D-400** in `ship/decisions.md`; `docs/threat-model.md`, `docs/review-protocol.md`.
- **Settled, not findings:** the first page of the list takes up to about 2.4 times the old time at 20,000 people (6 to 14 ms more, D-400); no index in this slice; the two accepted limits of section 5; a sign-out that the server did not hear of changes nothing until the year is over; F-T-048-203 is done in another slice. The text says openly that the tests of `shown.test.ts` were written after the code.

## Judge
1. **Does nobody without a sign-in appear to a stranger** in the list, in a profile, or as somebody to whom a request can be sent? Signed out, run out, signed out on one of two devices, at the very moment of the change. Is the refusal the same 404, in text and time, as for unknown, blocked and closed?
2. **Do friends and the two people of a pending request notice nothing?** Friend list, profile, chat, list of people, request list. And the other way round: can X tell a **held** request (one the server keeps back) from an ordinary one when S signs out?
3. **One condition:** is it the same everywhere, or can a place say yes where another says no? Look for other places that show or reach an account (reports, blocks, consent, calls, pushes) and say whether each is right without it.
4. **Pages:** no gap, no repeat, no endless page when somebody signs out or in between two pages, also when a whole page disappears.
5. **`jit=off` on the app's connections** (`createAppPool`): does anything get lost, above all when the address of the database carries its own `options`? Is the README sentence right, and are the numbers in the text believable? One measurement of your own is enough.
6. **`seed.ts`:** the tokens of the sample profiles are random, never stored or printed, and useless.
7. Tests: samples of deliberate breakages. Did any existing test get weaker? Is the text true, also the corrected S4b text (`pr-t048-s4b-body.md`)?

## Rules
- Severity and classes as in `docs/review-protocol.md`; BLOCKER and MAJOR need a named rule or a broken criterion AND a saved reproduction. First in every evidence text: `[missing context]` or `[ordinary mistake]`. IDs from the range in your prompt. For "status" use only: open, fixed, not-fixed, regressed.
- Change no file in place; changed copies only in `data/<name>` at the root of your folder, with the test tool's cache off or inside it. Single test files, at most 2 workers, about a minute per run; your own schema on the shared local Postgres, about 10 connections at most. Repeat a time-out once by itself.
- Commands as in D-331: new scratch files with your write tool, full paths written out, short plain commands; no heredoc, no variable in a redirect, no program name in a variable, no `rm` or `mv`. If a plain command is blocked, that step ends and goes under "not verified"; report the code. Nobody uses `dcg allow-once`.
- No commit, push, fetch, install, `sudo`, or write outside this folder. Leave the data of others alone, and your own scratch until the orchestrator has copied it. No private data to any outside service. No `.ai-handoff.md`, mem0 or memory files.
- Result as JSON: `{"summary","findings":[{"id","severity","class","status","file","line","title","evidence","test","decision": null}]}`. Finish with a short message: verdict, findings, what you ran, what you did not verify.
