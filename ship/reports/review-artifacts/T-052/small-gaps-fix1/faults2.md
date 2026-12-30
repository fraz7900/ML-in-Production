# T-052 small-gaps, second commit: faults (none committed; output was printed to the terminal, no log files)

| Finding | Fault (Edit tool) | Result | Run |
|---|---|---|---|
| 2315 | ended.ts: a chat with exactly one suspended person ends for good | 29-day story "AE" red, "ABE" green (1 failed, 12 passed) | safety/erase/s7-cases |
| 2315 | ended.ts: a chat with two suspended people ends for good | "ABE" red, "AE" green (1 failed, 12 passed) | safety/erase/s7-cases |
| 2316 | safety/routes.ts: a block also stores a block of the same person against an unrelated account | red, seed 1, "wrote outside blocks" on the extra blocks INSERT (1 failed, 2 passed) | safety/erase/s7-model |

Clean: safety/erase/s7- 17 of 17; typecheck and eslint on the two files silent.
