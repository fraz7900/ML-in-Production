# T-041 S5: design "a call ends when it must, and a block looks like any other end"

**Read-back first (D-283).** Answer five lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

Design only, at most 200 lines, exact, in the manner of `ship/reports/review-artifacts/T-041/t041-s4-rooms.md`. No code.

## What S5 must do (server, and the few places in the app)
1. **End a running call at once** when it may no longer go on: a block (both kinds of call), a suspension or ban, a restriction for this kind of call (`call_kind_restrictions`), an account that was closed (T-048), and, to be decided by you with the contract's list (`talk.ts:362-364`), the switch of a kind and an email that is no longer confirmed. Which cause is stored (`end_kind`: `blocked`, …), which event and which answer the other person gets.
2. **D-345, D-347: nobody learns of a block.** Close all known places in one design: the event `call.ended` names another cause; the texts while ringing (cancelled, declined, ended); the token route for friend calls (another code, another path, another time, F-T-041-701 for friends and 821); the name on the call screen that turns into "Your friend" (822). **Look for more of them yourself:** go through every reply, event, push, list and time that the other person can see around a block, for friend and practice calls, ringing and running, and list each with what it shows today and after S5. Say what cannot be made equal, and why that is acceptable or not.
3. **T-048 (`ship/reports/review-artifacts/T-048/design.md`, revision 3, sections 3.5, 4.2, 5):** what S5 has to do for closed accounts and for the one-direction block in calls.

## What exists
In the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only; tracked files with `git show <commit>:<path>`): the outlines `practice-calls-design.md`, `t041-s3-calls.md`, `t041-s4-rooms.md` in `ship/reports/review-artifacts/T-041/` (search for S5); `tasks/T-041.md`; D-250, D-276, D-292, D-299, D-302, D-318, D-345, D-346, D-347, D-354 in `ship/decisions.md`; `docs/project-map.md`, `docs/threat-model.md`, `docs/lessons.md`.
The code as it will be when all is merged: `aa65f224` (calls know their kind), `b006ea5a` (who gets into the room), `554886fd` (attendance), `d6e9ed55` (30-second loop), `2dbed28d` (the ring sweep's own timer), `5c6cf724` (the app's words). Name for each statement which commit you read.

## The design must contain
A recommendation in short; a table cause × kind of call × state (ringing, running) with what is stored, sent and shown; the table of what a blocked person can see, before and after; the locks and their order (a block takes the pair key; ending needs the call row; the clean-up waits for LiveKit); what an old server or an old app does beside it; tests, red first, and mutants; slices of about 400 lines with their order; what is not verified; questions to the user only if something really needs them (each on its own, with options and a recommendation).

## Rules
No change to a tracked file, no commit, push, fetch or install. Write only `data/t041-s5-design.md` in your folder; its branch belongs to another task. SQL only in a schema of your own on the project's Postgres, which you drop. Commands as in D-331 (no heredoc, no variable in a redirect, no `rm`). Nothing about this project goes to an outside service. Finish with a short message: the recommendation in three sentences, the slices with sizes, every place where a block can be seen today that is not in D-345 or D-347, and what surprised you.
