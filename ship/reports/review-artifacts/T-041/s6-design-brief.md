# T-041 S6: design "asking somebody for a practice call, and the call that starts from it" (server)

**Read-back first (D-283).** Answer five lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

Design only, at most 220 lines, exact, in the manner of `ship/reports/review-artifacts/T-041/t041-s5-design.md`. No code. The screens of the app come in a later slice; name only what they need from the server.

## What it is for
Two people who are not friends find each other by filtered browsing. One asks "shall we talk?" with a fixed prompt; the other says yes or not now; on yes a voice call of limited length starts between exactly these two. **Nobody is ever matched by the server, nobody can be called without having said yes, and a "no" of any kind must not hurt or give anything away** (blocked, signed out, busy, receiving switched off, suspended). It is the slice that creates the first real practice call; the feature stays OFF (`call_kind_switches`), and calls stay off until the conditions in the decisions are met.

## What the design must settle
1. **The routes** of a talk request (create, read, list if needed, answer, cancel) with the locked contract `packages/shared/src/talk.ts` (`TalkRequestCreate`, `TalkRequest`, `TalkRequestAction`, `TalkCallView`, `callEligibility`); each with codes, limits, idempotent repeats. If the contract does not fit somewhere, say where and propose the change; the orchestrator changes it.
2. **What each side sees** in every state, and what stays hidden. A table as in section 3 of the S5 design: for the asker, "not now", blocked, held back, signed out, busy, suspended, restricted, run out must look alike where the decisions ask for it (`closed`); in code, text, time, events, pushes, lists, and in what the asker can do next. Include somebody who asks again and again, many people, and two people who ask each other at the same moment.
3. **The accept:** in one transaction the request is taken, both people's single live call is claimed (027), and the call exists as `accepted` without ringing. Two accepts, accept beside cancel, run-out, block, closing, another call of either person, a friend call that starts at the same moment. Lock order: `talk_requests` before the call, everywhere (S5 design, section 5); prove that there is no circle with the paths of S5, the loops and the closing.
4. **Running out:** a request lives 60 seconds; who ends it, and what each side gets, also if the server was restarted.
5. **What S5 left for S6:** the event for the other person when a block withdraws an open request (the recipient of a held one is left out), test 10 with open requests, `closed` for early ends not worded more exactly (row 20).
6. **T-048 S6 (D-404):** an account without a sign-in cannot be reached by strangers; the same rule and the same reply here. What a new account on the same phone means for open requests and for requests held back by a line-block (T-048 design, 4.2).
7. **Pushes and quiet hours:** may a request wake somebody, and how, without a push that looks like a call (`PROJECT.md`: VoIP push only for an eligible ring).
8. **Limits** against pestering: per asker, per pair, per day; which already exist, which are missing. Numbers as server configuration, marked as assumptions.
9. **Proof before the switch may be turned on:** suspension, restriction, block and switch-off end a real practice call from beginning to end (S5c1).

## What exists
In the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only; tracked files with `git show <commit>:<path>`): `practice-calls-design.md` sections 2.1, 3, 4, 5, 7 (slice 6), 8; `t041-s3-calls.md`, `t041-s4-rooms.md`, `t041-s5-design.md`; `ship/reports/review-artifacts/T-048/design.md` (revision 3); `PROJECT.md` (product rules), `docs/project-map.md`, `docs/threat-model.md`, `docs/lessons.md`; in `ship/decisions.md` search for D-250, D-276, D-292, D-299, D-302, D-345 to D-349, D-354, D-363, D-379, D-397, D-404.
Code as it will be when all is merged: contract and app `5c6cf724`; calls and the loop that ends them `68b7f3b3`; token and accept `c0be3fae`; attendance `ec2fb1fe`; accounts `4dbb3157`, `fa1db22e`, `bba7ef9c`; who is shown `d1b13879`. Name for each statement which commit you read. Read narrowly; several of these are large.

## The design must contain
A recommendation in short; the state table of a request; the table of point 2; routes with codes; the transaction of the accept and the lock table; what an old server or an old app does beside it; tests, red first, with the breakage that turns each red; slices of about 400 lines with their order and what each waits for; what is not verified; questions to the user only where something really needs them (each on its own, plain words, options and a recommendation). Look for what is missing in this brief and say it.

## Rules
No change to a tracked file, no commit, push, fetch or install. Write only `data/t041-s6-design.md` in your folder; its branch belongs to another task. If you try something in SQL: a schema of your own on the project's local Postgres, which you drop by its full name. Commands as in D-331 (write tool for files, full paths, short plain commands; no heredoc, no variable in a redirect, no `rm` or `mv`; a blocked command is reported, nobody uses `dcg allow-once`). Nothing about this project goes to an outside service; no memory files. Do not start other agents. Finish with a short message: the recommendation in three sentences, the slices with sizes, the questions, what surprised you, what you did not verify.
