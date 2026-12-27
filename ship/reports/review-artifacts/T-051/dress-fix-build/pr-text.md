## What changes

- When the server has friend calls switched off, a sender who selects `voice_later` receives `400 invalid_request` for an eligible recipient. The server stores no request and queues no recipient notification. Ordinary questions still work. With friend calls on, senders can still use `voice_later`.
- The backend README gives operators the order for starting a fresh deployment, checking readiness and erasure, and issuing invitation codes. It also documents the raw invitation header format, the optional profile bio, the missing HTTP routes, and the responses for disabled friend calls.

## How it was checked

- The regression tests reproduced the bug at the starting commit and passed after the fix. Removing the guard and applying it with calls on each produced the expected test failures with the module cache disabled.
- Ran the friend-request, friend-calls-off, README and lock-site tests, workspace typecheck and lint.
