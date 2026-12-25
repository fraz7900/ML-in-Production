# Review: T-052 E0a, E9a, E9b1, E9b2 ("Delete my account") and T-053 S2b (small points), fresh Opus, round 1

Yaarian is a friends-first calling app. A person can delete the account in the app from the first day of the outside test. It cannot be undone, so: nobody deletes by accident, and the app never says something about it that it does not know. The server's half is built beside this and is not there yet. You wrote none of it.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`, `PROJECT.md` ("yaarian"); the contract `packages/shared/src/deletion.ts` with its words in `access.ts` and `account-status.ts` (commit `7e1bdb97`), every sentence; D-505, D-506, D-509 in `ship/decisions.md`; the briefs `ship/reports/review-artifacts/T-052/e9-brief.md` and, for the server's side of the promise, `e4-brief.md`; the findings of `data/reviews/t048-s5c-opus-r2.json` and `t051-h11b-opus-r2.json`; probes with a REAL React in `ship/reports/review-artifacts/T-051/h11b-opus-r2/` (use them again); the builder's texts `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/pr-t052-e9-body.md`, `pr-t052-e9b1-body.md`, `pr-t052-e9b2-body.md`, `pr-t053-s2b-body.md` (claims to be checked).
**Decided while it was built:** without an answer the app always says "We don't know if your account was deleted"; our own 401 to another request during the deletion is held until its answer is there; a call wins only before the tap on "Delete for good".

**Your folder** is in my message: `git switch --detach 7b1f33c0`, `npm run build:shared` in `projects/yaarian`. Read slice by slice, try things at the last head.

| Slice | Diff | New ids | Result file |
|---|---|---|---|
| E0a contract | 67f35029..7e1bdb97 | F-T-052-106 to 110 | `data/t052-e0a-opus-r1.json` |
| E9a request, sign-in | b4df189f..4f15c73c (with the plain merge of 7e1bdb97) | F-T-052-111 to 120 | `data/t052-e9a-opus-r1.json` |
| E9b1 screen | 4f15c73c..bf04e758 | F-T-052-121 to 130 | `data/t052-e9b1-opus-r1.json` |
| E9b2 entrances | bf04e758..2e6856b9 | F-T-052-131 to 140 | `data/t052-e9b2-opus-r1.json` |
| S2b | 2e6856b9..7b1f33c0 | F-T-053-271 to 285 | `data/t053-s2b-opus-r1.json` |

Status of F-T-051-101 to 105 and F-T-048-411, 412 in S2b's summary (their ids belong to other tasks, so not as findings there).

**Look hardest at**
1. **By accident or by somebody else:** every way to the request; double tap, late tap, back button, a question that closes and opens, a call in between, a rotation or a new start, two screens at once (sign-out and deletion), a suspended person.
2. **What the app says, against what is true:** each sentence of the screen against the contract and the briefs, for an active, a suspended and a banned person, with and without friends; the date in the phone's language; "deleted" only after our own 200; "we don't know" otherwise; nothing true about a deletion is lost when the app is closed at the worst moment and started again.
3. **After the 200:** what is left on the phone (store, memory, box of reports, timers, socket, notices, the install id, the invitation code); a new registration right after; the phone that cannot erase. Is anything sent after it?
4. **The held 401:** released in every end, also with a sign-out, a renewal, a suspension or a second deletion beside it; never lost, never applied to the next account.
5. **The contract** (written by me: be hard): untrue, unclear or impossible sentences; what an app that is out would need later (taking back, marks of the phone)?
6. **S2b:** the errors of the registration come one drawing later now: anything flickers, is lost or is said twice? The call on the waiting screen: whose name, which buttons, and is the profile setup still usable? An address: selectable, never a link.
7. **Real React:** what is said once, what is out of reach beneath; Android and iOS.
8. Faults of your own, an own cache folder for each; prove that each has loaded.

**Checks:** the slices' tests and their neighbours, session, client, registration, suspended, `SignedInApp`; the contract's tests; typecheck, lint. No full app run (clean: 3529). At most 4 workers, one run at a time; three other agents run server tests.
**Commands:** short plain ones, one step each; read with your read tool, not `sed` or `awk`; tools only from `node_modules/.bin`, never `npx`; no heredoc, no backtick, no `xargs`, no variable in a redirect, no `git checkout` of files, no `rm`/`mv`. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/t052-e9-opus-r1/` at the ROOT of your folder, copies without links; leave it until I write that my copy is made (jest caches in `cache/`, copies of source in `copies/`). No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public: no personal or device details in result files.
A BLOCKER or MAJOR needs a saved reproduction. A finding's id must belong to the task of its file. Write each file as soon as its slice is done, in the form of `data/reviews/t053-s2a3-opus-r2.json`. Do not stop for a read-back: start, and finish with a verdict for each slice, new findings in one line each, your answers, what you did not verify, and what `test:e2e` must show when the server is there.
