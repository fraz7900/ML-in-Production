# Last short delta, 258e6b2f..de22ac49, fresh Opus (O2)

No tracked file is changed. `setup.mjs` copied `app-last-q`, `astra-a14` and `astra-a15` of `T-051/last3-opus`; only the path of the other worktree is replaced. New here: `app-last-q/q/{asked,accepted,hole,unsaved}.test.ts`, `loader-orders.test.ts`, `app-last-q/{faults4,faulty4,many4.config}.js`.

From `projects/yaarian/apps/mobile`, after `npm run build:shared`:

- a probe: `../../node_modules/.bin/jest --config ../../../../data/last4-opus/app-last-q/jest.config.js --runInBand --forceExit --testTimeout=900000 --verbose --testPathPatterns='app-last-q/q/hole[.]test'` (about 4 minutes)
- the loader: the same with `loader.config.js`
- the faults: `APPSIDE=1 FAULTS=all4 TESTS='...' ` before the same command with `many4.config.js`

| Log | Result |
|---|---|
| `log-meet.txt` | old probes meet, meet2, meet3, reads, reads2: 42 of 43 green; H1 red, its server forgets the request |
| `log-asked.txt` | A4, A5, A8 red |
| `log-loader.txt` | 192 and 3072 orders, 0 wrong |
| `log-hole.txt`, `log-hole2.txt`, `log-hole3.txt` | first drafts of `hole.test.ts`: no refresh went out in the first, "silent failure" in the second was put too early. `log-hole3.txt` also has `accepted.test.ts` |
| `log-hole4.txt` | the one that counts: this head, and `fixS3` |
| `log-a14.txt` | 6 red; the same as last time without the tab |
| `log-faults.txt` | the table below |

## Faults: each changed product place taken back, 30 test files of the app for each, each proven loaded

| Fault | Place | Red? |
|---|---|---|
| a1, a2, a5 | the ref is not set; state instead of ref; the form tells nobody | red |
| a3, a4 | cleared at the opening, at the closing (the form says it at its start as well) | not red |
| o1, o2 | loading after an overtaken answer, failure | red |
| f1, d5, d7, d9, d12 | made-up refresh; end of a failed browsing; message kept; refresh under Show more dropped; message said | red |
| d1, d2, d4, d6, d11, d13 | the kept message cleared at six places | not red |
| d3, d8, d10 | end of an overtaken browsing; the check before the made-up refresh; the dropped refresh made up | not red |
| p1, p3, p4, p5, p9, p10, p12 | the list is asked; for this person; pending only; the offer comes back; conflict; the sentence; the hello chip | red |
| p2, p6, p7, p8, p11, p13 | order of the lists; old notice; the two `invalidate`; the question chip; the list closed after conflict | not red |
| s1, s3 | no listener at set-up; the listener in the form | red |
| s2 | the listener also under the question | not red (probably without effect: the question listens later) |
| l3f, l37 | F-T-054-75 | red |
| l41 | F-T-054-75, the words of the tabs | not red |
