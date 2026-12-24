## T-041 S6c0: open points of the last two reviews

**For users:** nothing new (practice requests are still switched off).

**What changes**
- A talk request that the contract refuses (only possible by hand today) no longer stops the sweep, a block or a closed account. Its end is stored, its event is left out, and `talk_event_failed` is logged (no id, no content; at most once a minute).
- One sentence in the backend README: a block that waits past the statement limit for a request row answers 500 and is not stored (F-T-041-2044; behaviour unchanged).
- Tests (F-T-041-2021 to 2026, 2042, 2043, 2045): the sweep for the person asked and for friend calls; the length in the twin (one helper for three files); suspended and run-out sign-ins; the keys before the row; nothing told when the COMMIT fails; the sweep on the maintenance pool; `closed_at`; the time after the wait; friend requests before talk requests; a clock that went back; a test key of the suite's own.

**Faults planted (each turns a test red):** the sweep sees only the caller; only practice calls; `not now`, block or closing reads shorter; a suspended account or a run-out sign-in may act; no pair keys; only one's own key; told before the COMMIT; sweep on the request pool; no `try` around the event; no log line; `closed_at` = `created_at`; no `GREATEST`; `expired` judged at the start of the transaction; closing takes talk requests before friend requests.

**Limits:** no deliberate fault for the retry of a slow server start (2026) or for two suite runs side by side (2045). No test for `GREATEST` in the sweep and the action.

**Results:** `talk/**`, lock scans, logging and delivery tests, typecheck and lint green. The full backend suite runs at the end of S6c1.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
