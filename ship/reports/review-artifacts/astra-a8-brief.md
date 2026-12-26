# Astra review A8: the joined version for the first test (T-051 J1, J1b, J2a, J2b and the A1 points)

Read `astra-common.md` beside this file first, with one change: try things at **`819bb174`** (`git switch --detach 819bb174`, `npm run build:shared`), and for the last slice at `ea314bd8`. Database: `yaarian_astra_a8_test`. Scratch: `data/astra-a8/`. **No probes that kill connections or processes** (D-518): where you want one, describe it and I have it run. No docker command except `docker image inspect` and `docker history` of `yaarian-backend:first-test-2`.

Yaarian is a friends-first calling app. The first outside test is by invitation, with friends and chat, without calls and without practice. J1 joined the server's and the app's lines, which many builders had made side by side; J2 gave friend calls a switch at the server and put all settings into one list. The A1 points repair what your group A1 found.

| Slice | Diff | New ids | Result file |
|---|---|---|---|
| J1 the joining | 0a823f97..7d1b7def (read the merge commits: what was decided by hand) | F-T-051-371 to 380 | `data/t051-j1-astra-r1.json` |
| J1b | 7d1b7def..f6128ce2 | F-T-051-381 to 383 | `data/t051-j1b-astra-r1.json` |
| J2a friend calls off (CRITICAL `calls/**`, `rooms/**`) | f6128ce2..f06bb521 | F-T-051-384 to 390 | `data/t051-j2a-astra-r1.json` |
| J2b ready to ship | f06bb521..819bb174 | F-T-051-391 to 395 | `data/t051-j2b-astra-r1.json` |
| A1 points, with the contract words | f6128ce2..ea314bd8 | F-T-051-396 to 400 | `data/t051-a1points-astra-r1.json` |

The single lines inside J1 had their own reviews; judge the JOINING: a line lost, a rule that one line made and the other does not know, an order that changed, a number of a migration.
**Decisions:** D-491, D-501, D-505, D-509, D-514, D-516, D-523, D-527. **Briefs:** `T-051/j1-brief.md`, `j2-brief.md`, `a1-review-brief.md`. **Opus results:** `data/reviews/t051-j1-opus-r1.json`, `t051-j1points-`, `t051-j1b-`, `t051-j2a-`, `t051-j2b-`, `t051-h10-0c-`, `t051-a1-opus-r1.json`. Their open MINOR (F-T-051-266 to 269, 281 to 283, 346 to 348) and Astra's 311, 321, 326, 327, 331, 336 are being repaired now (J3a, J3b): do not report them again, but say if you hold one of the MINOR for more, with the reproduction. Known and repaired elsewhere: F-T-052-252, 261, 271 (app), F-T-053-401, 402 (staff).

**Questions**
1. Go through the first two weeks of twenty invited people with this one version: a code, registration, a friend request, the first messages, a new phone, a lost phone, a block, a report, a deletion, an update of the app. Where do two lines of work meet that nobody tested together?
2. Friend calls and practice are off. What of the calls does a person still see or notice in the app or the server's answers (words, settings, consent, pushes, quiet hours, history)? Is any of it untrue or confusing while no call can happen?
3. The switches as a set: which pair of settings, each allowed alone, is wrong together? Which would you want refused at the start?
4. Going back: this version ran for a week, and the version before must be started again. What does it meet in the database and in the phones?
5. The migrations as they stand in one line now: an empty database, and the one of the version on `main`, filled. (A migration on a real copy: describe, or use your own database.)
6. If you could have three more tests before twenty people use this, which?
