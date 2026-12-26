# Astra delta review, 2026-12-26

Reviewed da1d7c6a..de22ac49 in the assigned detached worktree. Main checkout read only. Results are the four t0NN-last3-astra-r2.json files in the parent directory. Keep this directory as data/last3-astra when copying. The cache directories and __pycache__ are disposable. No symlinks or tracked edits. The original and delta briefs define the scope.

## Reproduction

Use the existing installation, build shared in projects/yaarian, then run the following from projects/yaarian/apps/mobile. Jest runs with one worker. All review caches live under data/last3-astra. Run the commands separately. The red tests assert the desired results.

```sh
../../node_modules/.bin/jest --config ../../../../data/last3-astra/jest.config.js --runInBand --forceExit 'last3-astra/(app-last-q/q/(two|astra|more|landing|open565|postlift)|orders|original565).test'
../../node_modules/.bin/jest --config ../../../../data/last3-astra/jest.config.js --runInBand --forceExit --testTimeout=60000 'app-last-q/q/meet[23]?.test'
```

The first command combines the focused runs saved as final-probes.log, old565.log and open565.log. original565 copies the clock suite from 78da5184 with import paths adjusted. The historical assertion was run with -t '565:|after known lift'. The second runs the unchanged meet, meet2 and meet3 probe sources. The config redirects the historical absolute fixture import and relative app imports to the reviewed worktree. meet.log includes these and astra. H1 assumes a server that forgets the POST, so use the persistent mock in astra for 73. The two q helpers use the real React and AppRoot with simulated responses and events. two uses PracticeCard with its actual view model and a fake door. orders is an isolated LoaderStore enumeration.

| Task | MAJOR | Reproduction and boundary |
|---|---|---|
| T-048 | 565 | open565 shows an accepted reconnect followed by an old refusal closing a report. The postlift control passes on head and fails with missMark. |
| T-048 | 579 | astra opens a message form during a pending person report. Success clears the new form's matching words. The unsent m1 → m2 → m1 case also demonstrates the shared draft. |
| T-048 | 662 | astra samples active before two later requests genuinely fail. The bar does not appear. Base auth modules pass. The server still enforces access. |
| T-052 | 516 | more overlaps Browse and Show more. The last person on the old page disappears. Base search modules pass. |
| T-052 | 517 | two holds a finger across the guard, touches with another, lifts that one and releases the first. A Yes escapes. Base practice modules pass. Practice is off for this launch. |
| T-054 | 73 | astra retains a pending request on the server. The same user can send again before the GET or after its failure. The server refuses the duplicate. |
| T-055 | 206 | more delivers hardware Back in the Save turn and Leave 620 ms later with PUT still outstanding. It reaches Settings. Real handset event timing remains unmeasured. |

For the three base controls prefix the first Jest invocation with FAULT=baseSearch, FAULT=basePractice or FAULT=baseAuth and restrict with -t 'manual Browse', -t 'second finger does not grant' or -t 'status sampled' respectively. Only the named modules are replaced in memory. Each base log identifies the loaded files. The named fault tables in faults.js include those exact snapshots. No full base checkout or suite run.

## Test evidence

Workspace typecheck including shared build passed (workspaces.log). The 34 changed suites ran serially without Jest cache, 467 passes (touched.log). No repeat of the builder's full run. table.md and additional.md record 65 individual changes, 36 detected by the selected suites and 29 still green. Each log begins with or contains its insertion evidence. A green fault can be redundant or affect only an untested path. Multiline expressions and branches were tested as units, with individual executable statement removals where meaningful. Formatting, comments and declarations coupled to the same branch have no separate run. The harness changes source in memory on transform. For example from the mobile folder run

```sh
APPSIDE=1 FAULT=defer ../../node_modules/.bin/jest --config ../../../../data/last3-astra/jest.config.js --runInBand --forceExit 'a7qSearchMeet.test'
FAULT=missMark ../../node_modules/.bin/jest --config ../../../../data/last3-astra/extra.config.js --runInBand --forceExit 'q/postlift.test'
```

orders.test.ts checked 2,432 combinations of ordering, success, failure, initial data, explicit and silent reads and disposal followed by reload. Loading and returned data were correct across them. In 44 all-failure cases with data and at least one explicit read, a silent failure finishing last suppressed the error. This is a store test. It does not establish that a manual inbox refresh exists.

probes.log contains 40 historical suites and 285 tests, including the app-last-q copies of the older A10, A11 and hij probes, P form and look cases, A14 and A15. 241 passed, 44 red. The red rows include earlier single-tap Block, immediate protected actions, two-GET expectations, sends to the same profile after success, changing disabled fields, responder-only simulations missing raw touches, absolute position assumptions, a clock boundary and the early retry allowed in D-540. A same-tick double invocation of confirmed Block still sends twice. Two filled buttons remain when both forms are open. I accepted one primary action per form given L3 and L4. The A15 coordinate retry with steps.log is in new.log, where the coordinate test passed. Disregard the early profile selector errors in that log, corrected in final-probes.log. No Yoga layout-bin in the supplied artifacts. No fresh native layout measurements, real phone, assistive technology, platform scheduling, live service, database, containers, full stress/crowd replay, package or contract review.

## Older tests

- a7k2ClockAndWalk was added after the base. Its later edit substituted an actual status lift for connectionAccepted, losing a distinct red case. old565.log and open565.log show why that matters. Keep both cases and the first genuine suspension after a lift. The test's synthetic currentAsked()+1 misses the always-zero fault.
- t033-s3f-one-report retains thanks on a reason change. Suppressing thanks on another message matches A7n. ReportWords variants, a7jReportMessage and openChatGone add guarded clock steps. The latter changes timing, not the assertions. h11bPoints, t033-s3e, other t033-s3f and t041 cases follow the D-538 confirmation path or advance the clock. Call exceptions remain.
- walk now checks independent confirmation, cancellation and POST counts on profile and chat. The report waits are justified. a7Fixes allows the extra spoken hook, with the covered case separately exercised. lookWalk adds input value and placeholder contrast. lookPeople uses a second recipient and checks that further offers disappear.
- b8Guards removes an invented occurredAt from an event. Restoring the schema requirement fails. questionGuards weakens a request count from two to one to match the single ordered read, while keeping navigation assertions. No other loss of a required assertion identified.

The merge preserves ProfileScreen exactly from 4e6b9d5c and DiscoveryScreen exactly from 6818e5de. T-048 safety behavior was unaffected by those final two branch changes. The live client still requires an explicit suspension response policy covering both directions of ordering. At socket open, SignedInApp calls joined.opened before onOnline. Blindly incrementing the mark there would discard genuine refusals from reads just started.

