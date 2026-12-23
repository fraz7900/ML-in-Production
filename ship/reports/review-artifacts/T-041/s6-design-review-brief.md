# T-041 S6 design (asking somebody for a practice call): independent check of the design

You check a design, not code. Nobody has built anything yet; a fault found now is cheap.

- The design: `t041-s6-design.md` (revision 1) in `/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-041/`; beside it the brief it answers (`s6-design-brief.md`), its SQL trial (`s6-design-trial/t041-s6-trial.mjs`), `t041-s5-design.md`, `t041-s3-calls.md`, `practice-calls-design.md`. `T-048/design.md` (revision 3). `PROJECT.md` (product rules), `docs/threat-model.md`, `docs/lessons.md`, `ship/decisions.md` (D-250, D-251, D-276, D-299, D-302, D-345 to D-350, D-354, D-363, D-379, D-397, D-404). Main checkout read only; the commits it names with `git show <commit>:<path>`.
- **My rulings so far:** no push in the first version and 60 seconds; the server never joins two people by itself; a refusal that depends on something A could not see is stored and never shown to B ("held") instead of a 409 (this changes the comment at `talk.ts:59`). Attack the last one if it is wrong. The question in section 14 goes to the user.

## Judge
1. **Does A learn anything about B that they should not?** Go through section 3 yourself with your own list of causes and moments: reply, time, `closed` early or late, a second ask, B asking A, limits, lists, events, the profile, the friend list, a new account on the same phone. Above all: can A tell a block from "not now"; can A read off when B is in a call or asleep; can the 429 or `conflict` be used as a probe?
2. **Is it honest and kind to people?** A waits for somebody who was never asked: is the wording acceptable, and is there a case in which A is misled in a way that harms them? Can B be pestered (many askers, one asker with patience, a new account)? Can a person be shut out of the feature without ever learning why (no confirmed email, barred)?
3. **The accept (section 9) and the locks:** try to break the claim "no circle" and "never an `accepted` request without a call, never a call without a yes". Bring in what the author did not mix: friend calls, the ring sweep, both loops (`68b7f3b3`), token and join, the clean-up, the closing of T-048 with its real order. An SQL trial or a small prototype with the real server code of one or two paths is welcome.
4. **Step 5 is said to be the last statement that can wait.** Is that so with the foreign keys, the indexes of 027 and the triggers of 026? What does the person see when it waits long?
5. **Migration 031** beside a running older server, and a rollback.
6. **Contract:** is each new word needed? Is something missing that the screens will need (for example how long to wait before asking again, or whether the other person was shown the request: they must not learn it)?
7. **T-048:** sign-in, line, closing, `USED`: right with `4dbb3157`, `fa1db22e`, `d1b13879`?
8. **Tests and slices:** does each promise have a test; would the mutants find the likely mistakes; are the slices each safe and near 400 lines; what is missing before the switch may be turned on?

## Result
JSON at the path in your prompt: `{"summary","findings":[{"id","severity","class","status","file","line","title","evidence","test","decision": null}]}`; for a design, "file" is the design and "line" its line. MAJOR = built like this it would break a named rule or a criterion of the brief; MINOR = everything else. First in every evidence text: `[missing context]` or `[ordinary mistake]`; for "status" use "open". Then a short message: verdict (may S6-0 and S6a start?), findings, what you tried, what you did not verify, and the one thing you would change if you could change only one.

## Rules
Change no file in place, no commit, push, fetch or install. Scratch only in `data/<name>` at the root of your folder. A schema of your own on the project's local Postgres, about 10 connections at most, dropped by its full name. Commands (D-331): write tool for files, full paths, short plain commands; no heredoc, no variable in a redirect, no `rm` or `mv`; a blocked command is reported, nobody uses `dcg allow-once`. Nothing about this project goes to an outside service. No memory files. Do not start other agents. Nobody pushes to `main`, force-pushes or deletes it.
