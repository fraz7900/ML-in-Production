# Review: order, spread, guards, and our own walk with the real React (T-052 A7f, A7f2, T-048 A7e), fresh Opus

Yaarian is a friends-first calling app. A7f and A7f2 settle the small points of the last reviews; A7e adds a walk through the whole app with the real React to our own tests, because the stand-in for React had hidden a crash (D-529). You wrote none of it.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`; D-524, D-528, D-529 in `ship/decisions.md`; the briefs `ship/reports/review-artifacts/T-052/a7f-brief.md`, `T-048/a7e-brief.md`; the builders' texts `T-052/pr-t052-a7f-body.md`, `T-048/pr-t048-a7e-body.md` (claims to be checked); the results `data/reviews/t052-a7b1-opus-r1.json`, `t052-a7b2-opus-r1.json`, `t052-a7c-opus-r1.json`, `t048-a7d-opus-r1.json`; probes with the real React `T-048/a7cd-opus-r1/` and `T-052/a7b-opus-r1/` (READMEs there); `projects/yaarian/docs/client-sync.md`.
**Your folder** is in my message: `git switch --detach` to the head you judge, then `npm run build:shared` in `projects/yaarian`. The two lines stand side by side on `ff150c47`.

| Slice | Diff | Points | New ids | Result file |
|---|---|---|---|---|
| T-052 A7f | ff150c47..e21d2484 | F-T-052-287, 288, 290, the return of many phones | F-T-052-336 to 345 | `data/t052-a7f-opus-r1.json` |
| T-052 A7f2 | e21d2484..39e70e17 | F-T-052-289, 291, 302, 303, 321 | F-T-052-346 to 355 | `data/t052-a7f2-opus-r1.json` |
| T-048 A7e | ff150c47..15253178 (tests only; the merge of ff150c47 inside is plain) | the walk | F-T-048-526 to 535 | `data/t048-a7e-opus-r1.json` |

**Look hardest at**
1. **The waits (A7f):** the first wait before a reconnection is now 0.5 to 6 s, a return waits up to 5 s more, the first status question 0 to 10 s. What does a person notice after a short tunnel, a change from Wi-Fi to mobile, a restart of the server: how long until a message appears? Is the one rule of A7d (a suspended person learns it within the promised time) still kept? Simulate a thousand phones; compare with the builder's numbers.
2. **Order:** answers that overtake each other in profile, search, requests, friends, chat; nothing old wins anywhere.
3. **The search:** only page 1 is read anew and takes the list's place. A person who reads on page 4 comes back after a second away: what do they see, does the list jump, is a card opened by a wrong tap?
4. **What is said (289):** each sentence once, when it is seen; the cases of F-T-048-506, 507 are not part of this.
5. **Guards:** the request's card; 301 and 302 with your own faults.
6. **The walk (A7e):** does it fail for every kind of mistake that blanks or breaks a screen? Plant ten in product code at places of your choice. Is any screen or state missing from its list that a tester of the first test can reach? Can it be green although nothing was drawn? It runs with the root's React 19.3.1 and the app pins 19.3.0: does that matter?
7. The two lines joined (`git merge-tree` only, or a trial in memory): does A7f's app pass A7e's walk? If you need the joined files, say so and I have them made.

**Checks:** the touched tests and their neighbours, typecheck, lint. No full app run (clean: 3694 and 3673). At most 4 workers, one run at a time. Scratch only in `data/t052-a7f-opus-r1/` at the ROOT of your folder, without links.
**Commands and the way to finish** as in `T-052/e9c-review-brief.md`: short plain ones, no heredoc, no `sed`, no variable in a redirect, no `rm`/`mv`, never `npx`; long runs as background commands whose log you read when they end; a dcg block is reported and not walked around. Leave your scratch until I write that my copy is made. No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public.
A BLOCKER or MAJOR needs a saved reproduction. `decision` null; status `open`, `fixed`, `deferred`, `regressed`. Points of another task than the file's go into its summary. No read-back: start, and finish with a verdict for each slice, the status of the old points, new findings in one line each, your answers, what you did not verify.
