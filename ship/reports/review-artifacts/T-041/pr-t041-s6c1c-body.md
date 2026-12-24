## T-041 S6c1c: the open points of the review of the yes

Stacked on `agent/T-041-s6c1b-repeat-and-sweep` (01622cff).

### What this brings for users
Nothing yet: practice calls stay switched off.

### What changes
- **2071, 2044:** the first yes gets a limit of 3 s (`ACCEPT_BUDGET_MS`), all its waits together. Past it: 503, nothing stored, the app may ask again. A block or a closing behind it is stored.
- **2086:** a double tap during the room's making gets 503 for one of the two, and the same call at the next try. That is how S6c1b behaves; its text ("a second yes that waited for the first gets the same call") was too strong. The test now forces the order and expects exactly this.
- **2087:** a repeat whose sign-in ended while it waited answers 401.
- **2088:** the sweep for the two also runs when making the room throws.
- **2074:** a run-out request that the contract refuses: the end is stored, the yes, cancel and "not now" answer `conflict`, the log has `talk_event_failed`. For cancel and "not now" this is one changed line in `endTalkRequest` (`talkUpdated` to `tellEnd`). A request of that kind that has **not** run out still answers 500 there, as before: the reply itself cannot be built.
- **2061, 2075:** the README sentence about a waiting block is moved and names the pair key and the yes; the practice-call settings have a line each.

### Tests and the fault that turns each red
`talk/accept.test.ts`; faults planted while loading, `--fsModuleCache=false`.

| Point | Test | Planted fault |
|---|---|---|
| the limit | "gives a yes up after its limit, and a %s that stood behind it is stored" (block, closing); "stores nothing for a yes that was given up…" | no limit; a limit of 10 s |
| 2086 | "answers 503 to a second yes while the first makes the room…" | the accepted row is a conflict |
| 2087 | "answers 401 to a repeat whose sign-in ended while it waited" | the sign-in is not read |
| 2088 | "ends the other requests of the two when making the room throws" | no `finally` |
| 2074 | "stores the end of a run-out row that the contract refuses, on %s" | `talkUpdated` again, in the yes and in the actions |
| `accepted` and `expired` only after the COMMIT | "tells nobody when %s is not committed" | told before the COMMIT |
| 503 for a call whose room may still come | "answers 503 when a repeat ends an over-time call…" | `cleanupPending` ignored |

The reviewer's other points (2072, 2073, 2089) have tests too: every fact behind the INSERT, the limit to one person, the pair key shared, the end no earlier than the start, the refusal's log word, the repeat of an over-time call, after a bar or suspension, and no sweep on a repeat.

### The reviewer's `faults.mjs`
All turn a test red except:
- `busy-not-logged`: the word is reachable only if the insert returns nothing while the second read finds nobody busy. A committed other call makes that read refuse first, and I could not force the order where it has ended in between.
- `expired-before-its-start`: a request that ran out was made at least its whole life ago, so its end cannot lie before its start.
- `c0-key-exclusive`: as the reviewer says, harmless; an action only makes others wait longer.
- `expired-told-before-commit` no longer fits the text (`tellEnd` now). The same fault written for the new line is red.

### Results
- `src/talk/`, `src/lock-sites`, `src/accept-marker`, `src/logging`, `src/delivery`, `src/config`: 849 passed; lock scan 62 sites, 0 violations; typecheck and lint clean.
- Full backend suite and `test:e2e`: at the head of S6c2, as the brief says.

### Limits
- The two tests of a late yes that wait inside the transaction have about 1.5 s to start in and wait about 1.5 s of the 3 s; a machine that stalls longer would fail them.
- While other suites ran on the same database, `accept.test.ts`'s schema setup passed its 30 s limit a few times (every test skipped, not failed); I did not look for the cause.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
