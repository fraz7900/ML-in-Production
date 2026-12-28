# Short look at four JOINS: T-052 E6 part 2, S5, S6c, S6a1 and S6a2 on today's main

You are a fresh reviewer; you did not write this. The four slices were reviewed at their old heads. This is a look at the joins, not a new review of
the slices. **Four verdicts, one for each head.** The orchestrator made the joins with plain merges; no line was changed by hand.

Main is `92439e08e825c68b55fb8ca9a276933ed88931bf`. It has S4 (the consent step) since this morning, with its repair. The four heads stand on each other:

| Slice | Head to judge | Its change is measured from | Reviewed old head | Old base |
|---|---|---|---|---|
| S5 (PR #232) | `14b8751b0eccc4da9511f18f56213a4811d295d6` | main `92439e08e825c68b55fb8ca9a276933ed88931bf` | `aff974315237ff9870a47163804bb6206e9ee1e1` | `cf570e02fc68e355734e899a37ab659db66f7bc6` |
| S6c | `c5d0b7b24add19af4900cb3b5dc86f1517a0f37e` | `14b8751b0eccc4da9511f18f56213a4811d295d6` | `a355809168a9d0f0adf8c6f4154e7d36acfcdecf` | `3856cd4b56bcc3e18e2bb9003c564bb0c5cfb4f4` |
| S6a1 | `ff8bb957b2336c668f367923ad9292d87a571fb1` | `c5d0b7b24add19af4900cb3b5dc86f1517a0f37e` | `96d00d4ce51a674bdd2295e6eb530c913b82f40b` | `3856cd4b56bcc3e18e2bb9003c564bb0c5cfb4f4` |
| S6a2 | `769f9c269472d1438670c522f579db0bd4b7b116` | `ff8bb957b2336c668f367923ad9292d87a571fb1` | `be5f65ddb667abc1edb3946ce528f59356a1f28c` | `96d00d4ce51a674bdd2295e6eb530c913b82f40b` |

Read first: `PROJECT.md`, `docs/project-map.md`, `docs/review-protocol.md`, `docs/lessons.md` Part D. The records of the old heads are in
`ship/reports/review-artifacts/T-052/` (`e6-s4-r2-*`, `e6-s5-r2-*`, `e6-s6c-*`, `e6-s6a-*`).

## Questions
1. **Is each change the reviewed one?** Compare the old diff with the new one for each slice, file by file. Expected: S5, S6a1 and S6a2 the same
   lines; S6c has 214 added lines instead of 294, because 80 of them (the rule for the lock scan and its test) came to S5 with its repair. Is anything
   lost, added or doubled? Is anything of main lost?
2. **Do the sides contradict without a conflict in the text?** S6a was written and reviewed on S4 and S5 BEFORE their repairs. Since then:
   - S4's step asks once more, before it says a word or commits its last act, whether work is left, and rolls back if so; `consentEraseWorkSql` has a
     reserved inner name (`consent_erase_row`). `eraseBarePairStep` uses that same condition inside its `DELETE`. Does it still mean the same there, for
     every state that S4's repair was about (the clock going back; a line that stands ahead)? Can a pair now be stuck between the two for ever, or can
     the bare row go while S4 would still say that something is left?
   - S5 has the lock-scan rule and an "asked again" of its own. S6c's second try stands on S5's old text. Do both still do what their tests say?
   - The map, the list of lock sites, the readers of the README, and the migrations (047 is there, 046 is not: it belongs to a slice that lands
     separately). Is a missing number refused anywhere?
3. **`finishAccountStep` on real rows at the top head:** one whole history of an account over the real routes, then all steps in order (chat, consent,
   call, bare pair, profile, last). Is `erased_at` stamped, and never one step too early?
4. **Two or three faults of your own** where the sides meet; say which test catches each.
5. **Each head by itself:** S5, S6c and S6a1 land before the ones above them. Is any of them red or untrue without the next?

**Run:** at the top head `src/safety`, `src/staff/asked-erased.test.ts`, `src/lock-sites*.test.ts`, `src/rooms/mint-*.test.ts`, `src/t2-old-calls.test.ts`,
`src/talk-schema.test.ts`, every test whose name holds "migration", typecheck, lint; at the three lower heads the files that the slice changes,
typecheck and lint. I run the whole suite myself.

**Known and open, not to be found again:** F-T-052-1260, 1360 (closed by S6c), 1381, 1382, 1420–1422, 1500–1502, 1640, 1650, 1660, 1670.

**Findings, form of the report, work rules:** `e6-s1-review-brief.md` from "**Findings:**" on. `result.json` holds the four verdicts. A file name for
every log is written out and new; no loops with log names. No read-back needed: this is short.
