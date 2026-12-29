feat(yaarian): a refused upload closes its connection (T-056 A6, 3 of 4)

- A refusal from the stage, or while the body still comes, answers `Connection: close`; the connection is cut 1 s after
  the refusal is sent. That also holds for an answer that waits behind an unread one.
- The further tests of the stage, the speed and the places over a real connection.

**Not in this slice:** the end of the request at 45 s (4 of 4).

## Test plan
- `src/files/**`, app and logging tests (15 files, 219 tests); typecheck, lint

🤖 Generated with [Claude Code](https://claude.com/claude-code)
