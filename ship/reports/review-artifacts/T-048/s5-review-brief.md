# Review: T-048 S5a1 to S5a4 and S5b (signing out is a decision; a phone with an account is asked), fresh Opus, round 1

Yaarian is a friends-first calling app. There is no way back into an account today, so two things in the app can cost a person everything: signing out, and a new registration on the same phone. These five small slices make both a decision. App only. You wrote none of it.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`, `PROJECT.md` ("yaarian"); `ship/reports/review-artifacts/T-048/s5-brief.md` (what was asked) and `design.md` sections 2, 3.1, 6; the end of `packages/shared/src/auth.ts`; the server's `auth/replace.ts`; the builder's texts `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/pr-t048-s5a1-body.md` to `s5a4` and `pr-t048-s5b-body.md` (claims to be checked).

**Your folder** is in my message: `git switch --detach d913d17f`, `npm run build:shared` in `projects/yaarian`. Read slice by slice, try things at the last head.

| Slice | Diff | Finding ids | Result file |
|---|---|---|---|
| S5a1 words, year | 54abbd56..c78c47bc | F-T-048-365 to 370 | `data/t048-s5a1-opus-r1.json` |
| S5a2 the question | c78c47bc..fd9d62b3 | F-T-048-371 to 380 | `data/t048-s5a2-opus-r1.json` |
| S5a3 closing by itself | fd9d62b3..b319dcf2 | F-T-048-381 to 388 | `data/t048-s5a3-opus-r1.json` |
| S5a4 socket and renewal | b319dcf2..70485735 | F-T-048-389 to 395 | `data/t048-s5a4-opus-r1.json` |
| S5b one phone | 70485735..d913d17f | F-T-048-396 to 410 | `data/t048-s5b-opus-r1.json` |

Status of F-T-053-161 in the file of S5a1.

**Look hardest at**
1. **Can anybody lose an account without having decided it on this screen?** Every way to `signOut`, `startOver` and a registration with `Close-Account`: double tap, a tap that comes late, the Android back button, a question that closes and opens again, a rotation or restart of the screen, two questions at once, a clock set back, the answer to a first registration arriving after "Go back".
2. **Does the question ever stand in the way?** A call that comes in while it is open must be seen and taken; a suspension, our 401; the running call and the practice call go on beneath it. What does the person hear and see (screen reader: is the question said, is the app beneath silent and out of reach)?
3. **The value of `Existing-Account`:** nowhere stored, logged, shown or sent when it was not confirmed; another account named; a malformed one; an older server without the header; a 409 to anything else.
4. **Registration as a whole** with the real server's answers: lost reply, sent twice, handle taken after "Close it", 429, 403. The person is never stuck and never told something untrue. Check each sentence of `accountTexts.ts` against what the server really does today (E2 and the later deletion are not on this line).
5. **S5a4:** three failed connections in a row lead to one renewal, not to a storm; offline for hours; a server that is down for all phones at once; the 401 at the end; the hourly hold.
6. **The year:** clocks that are wrong, an older server with 30 days.
7. Do the tests hold the promises? Faults of your own, an own cache folder for each.

**Checks:** the slices' tests and their neighbours, session, client, `SignedInApp`, calls beside the question; `test:e2e` once; typecheck, lint. No full app run (clean: 3342).
**Commands:** short plain ones, one step each; read with your read tool, not `sed` or `awk`; tools only from `node_modules/.bin`, never `npx`; no heredoc, no variable in a redirect, no `rm`/`mv`. One test run at a time, and never two in the background. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/t048-s5-opus-r1/` at the ROOT of your folder; leave it until I write that my copy is made (jest caches in `cache/`, copies of source in `copies/`). No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public: no personal or device details in result files.
A BLOCKER or MAJOR needs a saved reproduction. Write each file as soon as its slice is done, in the form of `data/reviews/t053-s2a2-opus-r1.json`. Do not stop for a read-back: start, and finish with a verdict for each slice, new findings in one line each, your answers, what you did not verify.
