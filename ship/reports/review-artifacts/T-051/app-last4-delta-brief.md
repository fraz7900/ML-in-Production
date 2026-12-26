# Last short delta: the joined app `258e6b2f..de22ac49` (fresh Opus = O2)

You wrote none of it. Yaarian is a friends-first calling app; its first outside test is by invitation, on Android, with friends and chat, without calls. Main checkout `/home/fraz79/projects/paseo-trial-repo`, read only. At `258e6b2f` another reviewer passed T-048 and T-055 and failed T-052 (496, 497) and T-054 (73). You judge ONLY the five commits after it (`35851868`, `fe67aeb9`, `4e6b9d5c`, `6818e5de`, merge `de22ac49`): product about 100 lines in 5 files under `projects/yaarian/apps/mobile/src`.

**Read:** `docs/review-protocol.md`; `ship/decisions.md` D-549; the last brief `app-last3-review-brief.md` beside this file (its rules hold here too, with your folder and head); the findings in `data/reviews/t052-last3-opus-r2.json`, `t054-last3-opus-r2.json`, `t055-last3-opus-r2.json`. The builders' texts are claims: `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-opus/data/pr-t051-app-last4-body.md`.

| Task | Points | New ids | Result file |
|---|---|---|---|
| T-052 | 496, 497 (MAJOR), 498, 457 | F-T-052-536 to 545 | `data/t052-last4-opus-r3.json` |
| T-054 | 73 (MAJOR), 75, 106 | F-T-054-136 to 145 | `data/t054-last4-opus-r3.json` |
| T-055 | 158, 191 | F-T-055-221 to 230 | `data/t055-last4-opus-r3.json` |

T-048 has no point here; say in your text whether anything of it is touched.

**Do**
1. The last reviewer's reproductions, unchanged, at this head: `ship/reports/review-artifacts/T-051/last3-opus/` (the meet and meet3 probes, the logs say how they ran). The builder of 496 to 498 did NOT run them, because one imports from another folder: copy what you need into your scratch.
2. The builder did NOT run planted faults one by one. Do it for every changed product line: take the change back, the test must turn red. A table: fault, test, red or not run.
3. `ProfileScreen`: while the list of my own requests is still loading, or could not be read, does the profile offer a hello or a question to somebody I have already asked, for a moment or for good? What does the person read when they tap then?
4. `loaderStore.ts`: `loading` after an overtaken answer or failure. Every order of two and three readings (answer, failure, silent, a new epoch): never stays loading for ever, never says a failure that a newer answer has settled, never hides one that stands.
5. `SignedInApp.tsx`: the changed form is known through a ref now and not through state. Is there anything drawn that needed the state, and is the question "Your changes are not saved" asked exactly when something is unsaved, also right after typing, after a failed save, and on the second visit?
6. The two merged branches both changed `DiscoveryScreen.tsx` or `ProfileScreen.tsx`: was anything lost or doubled in the merge `de22ac49`?

**Rules:** `git switch --detach de22ac49`, `npm run build:shared` in `projects/yaarian`; leave files that lie there. Touched tests, probes, faults, typecheck; NO full run (the builder's: 274 suites, 3926 tests, green). No database, no container. One test run at a time, ONE worker. Scratch only in `data/last4-opus/` at the root of your folder; leave it until I have copied it. This is the last pass for 496, 497 and 73: a MAJOR that is still open goes to the user, so say exactly what remains and give the reproduction.
No read-back: start, and finish with a verdict for each of the three tasks, old points and new findings in one line each, and what you did not verify.
