# S6b2: two more pieces of work before the reviews

Good work on both slices. I read them. Heads now: S6b2a `35ad0b475df7e30a0d5b1b0cc5bb6930bff80323`, S6b2b `139ee6d0c54bca42f54e9628f6338e3b2ef638e8`. Do A first, push, tell me the head, then go on with B.

## A. Cut S6b2a in two (550 added lines; the limit is about 400)
The end state stays exactly the tree of `35ad0b47`. Only a stop in between is new:

- New branch **`agent/T-052-s6b2a1-check`** from `d86c7b89e8165ce04684ef58d571b1c5d5140e6b`, one commit: the shared rules (`all-queues.ts`, `call-step.ts`, `ended.ts`, `last-step.ts`, `loop.ts`,
  `request-step.ts`) and **`erase check`** with its tests. `erase dry-run` stays there as it is at `d86c7b89` (the two old numbers), its older tests unchanged. Leave out what only `dry-run` needs
  (`COUNTED_TO`, `dryRunReport`, the `line` parameters, the comparison with the loop) as far as that makes the slice smaller without code that is written only to be thrown away. Aim: at most about 370 lines.
- What is not in it (`dry-run`, its tests) is the second half. You need not build it: I join the two so that the second branch keeps the tree of `35ad0b47`.
- `git push origin agent/T-052-s6b2a1-check` (no `-u`). Checks at that head: `src/safety/erase`, `src/lock-sites*`, the tests that read the README, typecheck, lint; each planted fault that belongs to `check` once more
  only if the code around it differs from `35ad0b47`.

## B. On `agent/T-052-s6b2b-switch`, on top of `139ee6d0` (at most about 150 further lines)
From the review of S6b1b (PASS, T-052.131; evidence `e6-s6b1b-r1-opus/`, read only). Tests first, seen red for the right reason:

1. **F-T-052-1800**, `loop.ts`: a stop is not seen between the questions, so `close()` waits for up to four more of them. Look at `stopped` before each question; also none after a stop during the chats' question.
2. **F-T-052-1801**, `loop-all.test.ts`: one case each for the five rules no test holds: (a) no room word for a pair that is not due; (b) a held call does not hide the free calls of the same pair from `erase_late`;
   (c) an account whose profile is erased but that is not finished is still late; (d) a pair ended by a deletion is late too; (f) a live friend call of a due pair that a room holds gets the room word.
   The faults are in `e6-s6b1b-r1-opus/faults.mjs`; each must now turn a test of the slice red.
3. **F-T-052-1802**, `last-step.test.ts:42`: fixed ids or both sides, so that a one-sided fault is red every time (show ten of ten).
4. `config.ts`: `return{ ...values` lost its space; put it back.
5. The new test "the real server starts with `ERASING=all`": show it red once (the refusal put back is enough).
6. README, restoring: say in the text that these four steps have not been tried.

Leave as they are: the app texts (`deletionTexts.ts`; a slice of its own later), practice (P1).

## Rules
As before (`e6-s1-t1-brief.md`, section "Both"). Port 5433, one test run at a time, **the first one not before 10:30**: my own full run and a reviewer are on the machine. Before anything that loads more than 20,000 rows: tell me and wait.
A new log file name written out each time. Your scratch and your database stay until I have copied.
