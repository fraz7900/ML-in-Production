# Review brief: T-052 E6 part 2, S6b2a1 and S6b2a2 (the operator's tools), and two short looks at joins

You are a fresh reviewer; you did not write this. Give **a verdict of its own for each** of these, at the full head:

| | Head | Base | Size |
|---|---|---|---|
| S6b2a1 `erase check` | `b7d0d66ec7c6ad292fa78cd928a2508dcffe0c14` | `d86c7b89e8165ce04684ef58d571b1c5d5140e6b` | 392 added |
| S6b2a2 `erase dry-run` | `af0d20de982cf93dc2b99a358b2e6407258f94c0` | `b7d0d66ec7c6ad292fa78cd928a2508dcffe0c14` | 185 added |
| join look S3 | `dc635630e344bf96f3292a2808f04da156f97cbe` | `769f9c269472d1438670c522f579db0bd4b7b116` | none of its own |
| join look S6b1a | `bf1585b36fc90ee98704530fa15bba0adf07da2e` | `dc635630e344bf96f3292a2808f04da156f97cbe` | none of its own |

**Read first** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `PROJECT.md`, `docs/project-map.md`, `docs/review-protocol.md`, `docs/lessons.md` Part D; in
`ship/reports/review-artifacts/T-052/`: `e6-design.md` sections 5, 6, 8; `e6-s6b-brief.md` (S6b2: what was asked); the builder's text last (`e6-s6b2-build/pr-s6b2.md`).

**What it is.** Before a person switches full erasing on (`ERASING=all`, still refused at both heads) they run two commands beside the server: `erase check` says what is due and what is late, `erase dry-run`
what the next turn would erase for good. A wrong number here leads a person to a wrong step that nobody can take back. Both only read. The loop, its steps and its words are reviewed (S6b1a, S6b1b)
and not to be reviewed again; but this slice moves some of their SQL into shared pieces, and that must change nothing for the loop.

## Try to break these
1. **The loop is unchanged.** Every piece moved or given a parameter (`duePairSql`, `dueProfileSql`, `latePairSql`, `waitingCallsSql`, `accountDoneSql`, the `line` parameters): the same SQL in its meaning for the loop and the steps,
   at both heads. `finishAccountStep` stamps by exactly the condition as before.
2. **`dry-run` against the loop.** Build worlds (many, random, small) and compare what it says with what the next turns in the mode `all` really erase, for each kind: too high, too low, or a kind it does not name.
   Also with a line that stands still, jumps by more than 24 hours, or is missing.
3. **`check`**: a state in which something is late and it says `result=ok` or exits 0; a state in which all is well and it says late. The three modes. An hour of room work. The days of the accounts.
4. **Only reading:** one read-only snapshot; can any way through take a lock that holds up the server, write, or leave a transaction open? The 60 seconds: what is seen when the time ends, and does the exit code say it?
5. **Privacy:** no id, name, text in any output, also in an error's.
6. **The known gap** (the builder says it): no test of `check` expects a number other than 0 for `due=` of requests, consents, profiles, friendships and accounts, or for any `oldest_hours`. Is what the code says there right? Show it
   with real rows, and judge the gap.
7. **Cost** with 20,000 friendships and 10,000 accounts, your own schema, never more rows than that: how long do both commands take, and do they slow the server beside them?
8. **Five faults of your own** over both halves; which test catches each.
9. **The two joins:** the join of S3 is `8c382763` (Opus PASS T-052.123, Astra PASS T-052.133) and `769f9c26` with nothing added; its tree is that of `50191c9ba868ce98c78465406505e698d39c03e2`, against which S6b1a was reviewed. The join of S6b1a has the
   tree of `cf54e45bb19a4022c61f72b0b3c443285bf66cb0` (Opus PASS T-052.129). Make the joins again yourself (`git merge-tree --write-tree`), compare the trees, look at what S3 and the four slices before it touch in common, and at S3's join run
   `src/safety/erase`, `src/friend*`, `src/lock-sites*.test.ts`, typecheck and lint. The files of S6b1a's join are those already tested; say so if the trees are equal.

**Run** at each of the two heads: `src/safety/erase`, `src/lock-sites*.test.ts`, the tests that read the README, typecheck, lint. I run the whole suite myself.

**Findings, form of the report, work rules:** as in `e6-s1-review-brief.md` from "**Findings:**" on; answers to 1 to 9. A new log file name written out each time; no variable in a redirect; no loops with log names.
