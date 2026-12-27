## What changes

- The backend upgrade tests wait until the server has accepted the expected connections before checking that they closed. Tests that read an HTTP answer wait for its status. This prevents a slow CI worker from checking the socket count or response too early.
- The backend setup guide explains how to create a fresh database with a dedicated login and documents the accept responses for live, finished, and expired friend calls while calls are off.

## How it was checked

- Replayed a stalled worker against the old and new tests. The 408 case now passes. The unread-client case now fails when the server leaves its socket open.
- Verified that the 408 test fails when the request timeout check has no effect and when the server closes the socket without answering.
- Ran the upgrade suite three times, the README and lock-site tests, workspace typecheck, and lint.
