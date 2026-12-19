# F-T-025-204 — Ring expiry worker is missing from the lock analysis and race tests

Design test sketch at b3064cb, not executed.

Pause withdrawal after locking a ringing call, cross the deadline and run expireRingingCalls. It skips the row. Release withdrawal and expect one expiry and one missed-call push. Reverse by pausing the worker after UPDATE before commit, then start withdrawal. Release the worker and assert a committed consent delete, one expiry, one cleanup enqueue and no decline or cancel.
