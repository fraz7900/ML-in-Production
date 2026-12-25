# Review: T-053 S9 (words in a report), fresh Opus, round 1

Yaarian is a friends-first calling app. Somebody who reports a person could only pick a category; now there is a field "What happened? (optional)". **This form is used in today's app**, on profile, chat and call, and on the card of a practice request (switched off). You did not write it.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`, `PROJECT.md` ("yaarian": report, privacy); `ship/reports/review-artifacts/T-053/s9-brief.md`, `pr-t053-s9-body.md` (claims to be checked); the report's contract in `packages/shared/src/safety.ts`; the server's side `services/backend/src/safety/routes.ts` (read only).

**Your folder:** `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-194-review-astra`: `git switch --detach d9eec346`, `npm run build:shared` in `projects/yaarian`. Files of others in `data/` stay. **Diff:** `3db8cf39..d9eec346`. **Findings:** F-T-053-41 to 60, result `data/t053-s9-opus-r1.json` (form as `data/reviews/t041-s7-p9a-opus-r1.json` in the main checkout; `decision` null).

**Look at**
1. **Words never lost and never kept too long:** a ring, a call that ends, a failed sending, "Back", turning the phone, a second person's form, "Close", sent, sign-out and the next account on this phone. The words are kept per person for the session: can they appear in a form where they do not belong, or go out with the wrong report?
2. **Privacy:** no word in a log, error, storage or screen of somebody else; what another person holding the phone can see.
3. **The rest of the form is as before** for everybody today: categories, thanks, the block beside it, the double-tap guard, a report that waits for the network, two reports to different people.
4. **`KeyboardAvoidingView` now reaches every screen** (the builder's own doubt): what changes for chat, registration, settings, a call, on Android and iOS (read React Native's source where needed)? Is anything pushed twice or left covered?
5. Too long, only spaces, signs that the contract refuses, a server's 400; the sentence about names and addresses.
6. Screen reader, largest type, 48 high.
7. Do the tests hold what the text promises? A few faults of your own, own jest cache folder for each.

**Checks:** the tests of the form, safety, `SignedInApp`, chat and registration, typecheck, lint. No full app run (clean at this head, 3144).
**Commands:** short plain ones, one step each; read with your read tool, not `sed` or `awk`; tools only from `node_modules/.bin`, never `npx`; no heredoc, no variable in a redirect, no `rm`/`mv`. One test run at a time, no load. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/t053-s9-opus-r1/` at the ROOT of your folder; leave it there until I write that my copy is made (jest caches in `cache/`, copies of source in `copies/`). No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public: no personal or device details in the result file.
A BLOCKER or MAJOR needs a saved reproduction. An account limit may be near: write the file early and add to it. Do not stop for a read-back: start, and finish with the verdict, one line for each finding, your answers to 1 to 7, what you did not verify. Keep it short.
