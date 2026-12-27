## Keep closed safety outboxes empty and tighten the upgrade timeout test

- Return 0 for an outbox start after close, leaving the report or Block request out of session memory. Covers F-T-048-850 and F-T-048-855.
- Stop a retry when a synchronous Block or report notice closes the outbox. Clear the in-flight report flag in `close()` so it is already clear when the close is published. Covers F-T-048-851.
- Measure the backend test's 2,500 ms lower bound from the server's `upgrade` event and report a missing event after the existing socket checks. Covers F-T-051-780 and F-T-051-785.

The four new mobile tests reproduced their respective defects before the fixes and passed afterward. Removing each of the four mobile protections independently reproduced its corresponding failure with caching off. The full mobile suite passed with 4,257 tests across 293 suites, with 10 tests marked todo.

The backend timing test rejected a 2.2 s timeout with and without a 600 ms connection-to-upgrade stall and also with a stall 200 ms into the pause. The healthy timer passed all tested stall schedules, including an upgrade observed after the pause. Suppressing only the test's event observation produced the explicit missing-upgrade error. The full upgrade test file passed all 38 tests in three runs, including two concurrent runs on the same core. Typecheck and lint passed.
