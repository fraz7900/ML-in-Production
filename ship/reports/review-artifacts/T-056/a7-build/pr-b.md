test: the rest of the tests of the file route (T-056 A7b)

Tests, on top of A7 (`2be3f44c0`). No code changes; one comment in `give.ts` is corrected: which Node 24 releases
need the watch on the connection.

## What is tested

- One statement decides and reads; no byte of a refused file is read.
- Nothing of a database error is in the answer or the log.
- The start stops on a wrong name or type of a kind, no rule, an empty rule, or a name used twice.
- A person's third question waits and then goes; after 2 s it gets 503. One that leaves while it waits frees nothing
  and never reaches the database.
- The server has 16 places, the 17th waits, and all 16 can be taken again afterwards.
- Answers queued on a connection that goes leave their places free; six questions add one `close` listener to it.
- The time of an answer is 3 s plus its size at 20 kB/s, judged from both sides with a 40 kB file (5 s in all).

## Not tested

- A slow reader just above 20 kB/s: Node gives no way to make the test's own socket buffer small.
- The second look for a 401.

## Planted faults (Node 24.21.0)

| Fault | Result |
|---|---|
| A place freed twice | red: third question (and three tests after it) |
| No time for a file | red: time of an answer |
| Time without the size | red: time of an answer |
| No watch on the connection | **green**: 24.21.0 itself closes queued answers. The test for queued answers would go red without the watch only on an older 24.x; that is read from Node's source, not run. |
| The rule in its own statement | red: no byte of a refused file, and two more |
| The start check left out | red: start check |

🤖 Generated with [Claude Code](https://claude.com/claude-code)
