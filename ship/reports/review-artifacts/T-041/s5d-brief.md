# T-041 S5d: the call screen keeps the name it has shown

**Read-back first (D-283).** Answer five lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

App only, about 130 lines with tests. Branch `agent/T-041-s5d-name` (from `5c6cf724`), checked out in your folder, packages installed. Paths below are under `projects/yaarian/apps/mobile/src`.

## What it is for
When somebody blocks a friend during a call, the friend disappears from the other person's list at once. The call screen takes the name from that list, so it can turn from "sam" into "Your friend" (F-T-041-822). **That tells the person that they were blocked. Nobody may learn that from the call (D-345).**

## Build
1. `viewmodel/peerLabel.ts`: one small pure function that keeps the last name found for this `peerId` while a call is shown. A missing friend never replaces a name. A name that is found late still replaces "Your friend". The key is `peerId`, not `gen`: `gen` moves on when the call ends.
2. `CallLayer.tsx` uses it, for every state of the call screen, also after the end until the screen is gone.
3. Nothing else: no text changes, no new request, no event, no contract, no package.

Design: `ship/reports/review-artifacts/T-041/t041-s5-design.md` in the main checkout `/home/fraz79/projects/paseo-trial-repo`, row 9 of section 3, "App" in section 4, tests 11 and 12 in section 8.

## Tests first (they must fail before the change)
- **11:** the friend leaves the list (a) during the call, (b) after its end: the name stays. A name that arrives late replaces "Your friend". The next call with somebody else shows their name, never the old one. Use the real `CallLayer`, not only the function.
- **12:** `call.ended`, `call.declined` and `call.cancelled` cause no request for the friend list or a profile. This is already so; the test keeps it so. Show once that it turns red when a resync is added to the end of a call.
- Break the function on purpose: key left out; name kept for every person; "Your friend" allowed to replace a name. Each must turn a test red. Undo each.

## Rules
- You may change no existing test. If one turns red, stop and tell me.
- Write new code in the style of the files around it; no mutation of React state, no `console.log`, no comment that repeats the code.
- Checks, from `projects/yaarian`: single test files while you work; at the end the whole mobile suite, typecheck and lint side by side (at most 4 workers altogether), then `bash scripts/check.sh` in the root of your folder.
- Commands: new files with your write tool, full paths written out, short plain commands; no heredoc, no variable in a redirect, no program name in a variable, no `rm` or `mv` (D-331). A blocked plain command ends that step and is reported as not verified; a blocked git command: report the code and WAIT. Nobody uses `dcg allow-once`.
- No `git fetch`, no install, no `sudo`, no write outside your folder and `/tmp`, no private data to outside services. No `.ai-handoff.md`, mem0, memory files or ledger.
- Commit with `git add <file>` and `git commit`; push the branch once, when everything is green. No pull request (GitHub checks are stopped). Nobody pushes to `main`, force-pushes or deletes a branch.
- Text for the later pull request into `data/pr-t041-s5d-body.md`: what changes for the person, how it works, tests, what is not covered (practice partners who are not friends are always "Your friend"; that belongs to the screens slice).

Finish with a short message: head, changed lines, what each test proves, results, open points.
