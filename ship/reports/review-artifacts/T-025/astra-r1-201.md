# F-T-025-201 — Concurrent moderation can deadlock across three calls

Design test sketch at b3064cb, not executed.

Use four active accounts with live AB, BC, CA and AD calls. Disable scan and maintenance. Start three transactions for suspending A, B and C, each holding only its target account. Exercise one legal row order of the unordered FOR UPDATE at line 44 using a test cursor or per-row lock barriers. Lock AB for A, BC for B and CA for C. After a barrier let A request CA, B request AB and C request BC. Each waits on the next. PostgreSQL aborts one with 40P01. If A loses, AD remains live and A active. Assert all three status changes commit, every call ends once and no transaction gets 40P01. With a common ORDER BY id COLLATE "C", synchronize before call acquisition and verify ordered acquisition instead of forcing the impossible cycle.
