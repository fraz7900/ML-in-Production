## What changes

- Upgrade tests check for replies within the original observation windows. The two connection-reuse tests also keep watching after the second reply so they can catch an early disconnect.
- Practice-call concurrency tests wait for the specific PostgreSQL lock they are meant to observe. Failures show the last lock seen. The two create tests that check for an unexpected completion still detect when the second request gets through.
- The backend setup guide tells operators to use letters and digits in the database password so it can go directly in the database URL.

## How it was checked

- Replayed the reviewers’ delayed-close, late-refusal, wrong-status and stalled-worker cases. Repeated the earlier upgrade checks for missing and silent request timeouts.
- Reproduced the PostgreSQL observation race with a temporary advisory lock. Verified the fix and planted a persistent wrong wait in each affected file to check its diagnostic.
- Ran the full upgrade suite three times, with two runs sharing one core. Ran the full talk suite twice in separate databases, the lock-site checks, typecheck and lint.
