# O: faults chosen before reading srv4-build/pr-body.md (2026-12-27 01:29)

| Id | File | Fault | Question |
|---|---|---|---|
| A1 | app.ts | the `closing` check stands before `redis.ping()`, not behind it | does 591 prove the position? |
| L1 | lock-sites.ts | the read-only INSERT rule only knows `^INSERT` (a statement that starts with it) | does 590 cover a CTE? |
| S1 | index-shutdown.test.ts | after a kill error the clean-up still waits for the child (`canWaitForChild = false` gone) | does 582 notice? The real kill error leaves a live child, so the wait would hang |
| S2 | index-shutdown.test.ts | `setup` no longer aborts the step (`controller.abort()` gone) | does anything notice the step left behind? |
