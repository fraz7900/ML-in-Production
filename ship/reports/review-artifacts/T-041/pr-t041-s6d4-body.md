## T-041 S6d4: the switch-on list of practice calls, and the last small points of the server part

Stacked on `agent/T-041-s6d3-open-points` (d4d34c3b).

### What this brings for users
Nothing yet: practice calls stay switched off. The person who operates the server gets a complete list of what must hold before switching them on.

### What changes
- **2439:** the README's list has every row of design section 11, now also the legal and age work and, last, the user's own separate yes (D-276); and the condition to measure the database connections again (D-481). `talk/readme.test.ts` holds the last two rows.
- **2440:** barring a person works over a stored, expired bar. `talk/readme.test.ts` runs the README's SQL (on, off, bar, lift, running calls) against a test schema.
- **2446:** one rollback recipe, with the check for running practice calls; the note on migration 032 points to it.
- **2453:** `accept-beside` runs a half again only if `pg_locks` showed that somebody outside the test held the key of all closings.
- **2454:** the comment at the yes's limit is corrected, not the behaviour: each of the two transactions has 3 s, so a yes that arrives while the first is being stored can take about twice as long.
- **2431:** each row of an open request states the status, the error word and how the request is left.

No change in what the server does: the only change outside tests and the README is the comment.

### Faults
| Planted | Result |
|---|---|
| the README's bar without `ON CONFLICT` | red |
| the key of all closings held elsewhere for 3.3 s | green: the half is run again |
| the same, and the holder is never noted | red |
| two 503 answers with no holder | red |
| the same under the old rule, for comparison | green, which was the gap |
| a block ends an open request as a closing does | red (both block rows) |

### Results
- `talk/**` and the lock scans: 907 passed, 3 skipped (43 files); 64 lock sites, 0 violations.
- Typecheck and lint clean; `check.sh` exit 0.
- No full suite: the server's behaviour does not change.

### Limits
- The test holds only the two missing conditions by their words; the other rows of the list are not held by a test.
- The holder of the key is looked for every 50 ms. A hold shorter than that would be missed, but it could not use up the yes's 3 s by itself.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
