## Report submissions and upgrade timeout coverage

- Keep the in-flight report reservation through outbox close. The operation that took it releases it when it finishes. A retained Send report callback can still send its first report during sign-out drain, and a second press while that report is in flight sends no duplicate. Covers F-T-048-861 and F-T-048-870.
- Stop a retry if its attempt notice closes the outbox. Return zero and leave nothing in the outbox if the notice inside `started()` closes it. Covers F-T-048-862, F-T-048-863, F-T-048-871 and F-T-048-872.
- Start the backend test's 2,500 ms measurement at the tested socket's first positive timeout call. Report a missing timeout explicitly. Covers F-T-048-860 and F-T-048-873 (T-051).

The mobile regressions reproduced on the starting head, passed with the fixes, and failed again when the relevant change was reversed in isolation. The first-report test passed on main. The backend test passed every healthy stall and rejected the 2.2 s timeout with and without each stall.

All 38 backend tests passed in the three matrix control runs, including two concurrent runs on one core, and in a plain run after the comment was added. With caching disabled, the full mobile suite passed 4,262 tests across 293 suites, with 10 marked todo. Typecheck and lint passed.
