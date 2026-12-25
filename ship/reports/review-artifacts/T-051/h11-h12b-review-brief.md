# Review: T-051 H12b and H11 (the app says its version, shows "please update", asks for an invitation code), fresh Opus, round 1

Yaarian is a friends-first calling app. The first app that leaves the house must understand two answers of the server, because it cannot be taught later: "this app is too old" and "a code is needed". App only. You wrote none of it.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`, `PROJECT.md` ("yaarian"); the contract `packages/shared/src/access.ts` at `a1255c39`, every sentence, and D-496 in `ship/decisions.md`; `ship/reports/review-artifacts/T-051/h11-h12b-brief.md` (what was asked); the builder's texts `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/pr-t051-h12b-body.md` and `pr-t051-h11-body.md` (claims to be checked).
**Accepted by me:** the card of a practice request is covered by the notice; the catalog is asked only at a return after a refusal; "Continue" when signed out also shows "Please update Yaarian."; the Android back button comes with T-048 S5c, built now (so are the ten small points of `data/reviews/t048-s5*-opus-r1.json`: no findings).

**Your folder** is in my message: `git switch --detach ac9dcc2f`, `npm run build:shared` in `projects/yaarian`.

| Slice | Diff | Finding ids | Result file |
|---|---|---|---|
| Contract | 4ff6e61c..a1255c39 | F-T-051-61 to 65 | `data/t051-h10-0-opus-r1.json` |
| H12b | d913d17f..89bfbe1a (with the plain merge of a1255c39) | F-T-051-41 to 50 | `data/t051-h12b-opus-r1.json` |
| H11 | 89bfbe1a..ac9dcc2f | F-T-051-51 to 60 | `data/t051-h11-opus-r1.json` |

**Look hardest at**
1. **The contract** (CRITICAL, written by me: be hard): is a sentence untrue, unclear or impossible to keep, for the app or for the server (registration in `auth/replace.ts`)? Does an app or a server without it go on working? Is anything missing that a build already on phones would need later?
2. **Protection stays possible with an app that is too old:** block, report, taking a consent back, declining, ending a call, signing out: from every state of the notice, really through the screens. Nothing that runs is ended, no key is erased, no loop of questions; what if the server answers "too old" to everything for days, or changes its mind back and forth?
3. **A server that is newer than the app:** an answer it does not know at a registration and elsewhere; only our own words count, not a proxy's.
4. **The code:** nowhere stored, logged, shown elsewhere or sent when the person did not type it; every way through the registration together with the question "This phone already has an account" (T-048 S5b), the taken handle, 429, no answer, a second tap, a pasted code with blanks and dashes. Is a person ever stuck or told something untrue? What does a phone with an account see?
5. **Screen reader:** the notice is said once, the app beneath is silent; the new field and its errors are said on Android and iOS.
6. Do the tests hold it? Faults of your own, an own cache folder for each; prove that each has loaded.

**Checks:** the slices' tests and neighbours, session, client, registration, `SignedInApp`; typecheck, lint. No full app run (clean: 3411). `test:e2e` only if you doubt the way through the real server.
**Commands:** short plain ones, one step each; read with your read tool, not `sed` or `awk`; tools only from `node_modules/.bin`, never `npx`; no heredoc, no `xargs`, no variable in a redirect, no `rm`/`mv`. One test run at a time, at most 4 workers: a full server suite runs beside you. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/t051-h11-opus-r1/` at the ROOT of your folder, copies without links; leave it until I write that my copy is made (jest caches in `cache/`, copies of source in `copies/`). No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public: no personal or device details in result files.
A BLOCKER or MAJOR needs a saved reproduction. Write each file as soon as its slice is done, in the form of `data/reviews/t053-s2a2-opus-r1.json`. Do not stop for a read-back: start, and finish with a verdict for each slice, new findings in one line each, your answers, what you did not verify.
