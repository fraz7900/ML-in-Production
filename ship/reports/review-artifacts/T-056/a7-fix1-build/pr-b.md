test: the rest of the tests of the file route (T-056 A7b)

Tests, on top of A7 (`85cea6f35`). No code changes; one comment in `give.ts` is corrected: which Node 24 releases
need the watch on the connection.

## What is tested

- One statement decides and reads; no byte of a refused file is read.
- Nothing of a database error is in the answer or the log.
- The start stops on a wrong name or type of a kind, no rule, an empty rule, or a name used twice.
- A person's third question waits and then goes; after 2 s it gets 503. One that leaves while it waits frees nothing
  and never reaches the database.
- The server has 16 places, the 17th waits, and all 16 can be taken again. With all taken, a person whose wait ends or
  who leaves gets their own place back at once.
- The sign-in uses none of chat's connections.
- Redis away at either limit: 503, no file, and the place comes back.
- A friend from either side of the pair; an ended friendship counts as a stranger.
- A 200 has exactly the expected headers.
- The database connection is back before the first byte, for a lone answer and for answers that cannot go out.
- Answers queued on a connection that goes leave their places free, with one `close` listener on it. After many answers
  on a connection nothing is kept and none is cut late.
- The time of an answer is 3 s plus its size at 20 kB/s from when the statement has settled: the exact number, and the
  cut from both sides.

## Not tested

- A slow reader just above 20 kB/s: Node gives no way to make the test's own socket buffer small.
- The second look for a 401.
- The watch on the connection: on Node 24.21.0 a queued answer gets `close` by itself, so the tests pass without it. The
  test for queued answers would go red only on an older 24.x; that is read from Node's source, not run.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
