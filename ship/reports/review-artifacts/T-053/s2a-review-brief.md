# Review: T-053 S1c, S2a, S2a2 (a suspended person keeps the account and is told so), fresh Opus, round 1

Yaarian is a friends-first calling app. The server answers 403 `suspended` to a suspended or banned person and can say until when and why (S1a, S1b: reviewed). S1c closes six small points on the server. S2a teaches the app the 403, closes everything that runs and keeps the key; S2a2 is the one screen such a person sees. S1c is CRITICAL (`auth/**`). You wrote none of it.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`, `PROJECT.md` ("yaarian"), `docs/threat-model.md`; `data/reviews/t053-s0-opus-r1.json`, `-s1b-opus-r1.json`, `-s1a-opus-r1.json` (79), `-s9d-opus-r2.json` (106 to 109); under `ship/reports/review-artifacts/T-053/`: `s2a-brief.md`, the texts `pr-t053-s1c-body.md`, `pr-t053-s2a-body.md` (claims to be checked), `s9d-opus-r2/`; the contract's comments in `packages/shared/src/account-status.ts`; D-491 in `ship/decisions.md`.

**Your folder** is in my message: `git switch --detach 054c3a05`, `npm run build:shared` in `projects/yaarian` (the server of S1c is in it).

| Slice | Diff | Finding ids | Result file |
|---|---|---|---|
| S1c | 1f5cc9e9..4ff6e61c | F-T-053-131 to 135 | `data/t053-s1c-opus-r1.json` |
| S2a (with the points of S9d) | 4a1b85cc..d1e6e04d (4a1b85cc is the merge of `e68091c5` and `4ff6e61c`: a plain one?) | F-T-053-136 to 150 | `data/t053-s2a-opus-r1.json` |
| S2a2 | d1e6e04d..054c3a05 | F-T-053-151 to 160 | `data/t053-s2a2-opus-r1.json` |

Status of the old points: 121 to 126 in S1c's file; 79, 106 to 109 in S2a's.

**The builder names four weaker proofs; look exactly there:** for a call only the controller's end is shown, not the microphone and the room; for a practice request nothing was in flight; for a chat only that the screens are gone; waiting reports only at the box. Try each with the real controllers and the media stand-in: at the moment of the 403 is the microphone off and the room left, once, in every state of a call; does a request, a yes, an "End" or a socket go on or come back afterwards; does anything of the old session show, sound or send later?

**Look also at**
1. **The key:** every method of the client, at start, in the middle, at renewal, at sign-out, with a proxy's 403, an older server, no answer: never erased by a 403 or 503; a real 401 still ends the session.
2. **Coming back:** lifted, prolonged, suspended again quickly; fresh lists; no loop of questions to the server; the phone's clock wrong.
3. **The screen:** each sentence true and as in the brief; nothing says or hints that somebody reported the person. Decided and coming with the fix pass, not a finding: a ban with `adults_only` will say "Your account can no longer be used. Yaarian is for adults only." instead of "it broke our rules".
4. **Sign out** in two steps; what a stranger with the phone sees.
5. **Everybody else:** is anything different for a person who is not suspended (start, reconnects, one more question after a closed socket)?
6. Screen reader, largest type, 48 high.
7. Do the tests hold what the texts promise? Faults of your own, own cache folder for each.

**Checks:** the slices' tests and their neighbours, session, client, calls, `SignedInApp`; the server's `auth/**`, migrations and lock scans for S1c; typecheck, lint. No full runs (clean: app 3273, server 2677).
**Commands:** short plain ones, one step each; read with your read tool, not `sed` or `awk`; tools only from `node_modules/.bin`, never `npx`; no heredoc, no variable in a redirect, no `rm`/`mv`. One test run at a time, no load. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/t053-s2a-opus-r1/` at the ROOT of your folder; leave it there until I write that my copy is made (jest caches in `cache/`, copies of source in `copies/`). No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public: no personal or device details in result files.
A BLOCKER or MAJOR needs a saved reproduction. Rate a finding as if somebody were suspended today. Write each file as soon as its slice is done. Do not stop for a read-back: start, and finish with a verdict for each slice, the status of the old points, new findings in one line each, your answers, what you did not verify.
