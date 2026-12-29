feat(yaarian): the stage before a file's body, switched off (T-056 A6, 2 of 4)

The receiver in `files/receive.ts`. No route of the server uses it: the list of kinds is empty, `FILES=on` still does
not start, and nothing a person can notice exists.

- A feature gives the kind, the route, the target and the answer. Its own scope reads the kind's content types only.
- One stage before the body, 5 s: type, length, size and key; sign-in inside `admit`; saved profile; 10 tries a minute;
  room in the store unless the key is known; a place. After each wait the stage goes on only if its time is not over and
  the phone is still there. A query that runs may still settle; the sign-in counts as one (D-610).
- The sum of the store that the stage reads is at most 10 s old when it is used.
- A body that cannot be read frees its place at once.
- `files_full` stands in the log at most once a minute, by its notice; the request's line leaves the word out. The
  answer is unchanged.
- Small changes beside it: `Kind.types`, the `uploads` limit, `OTHERS_END_PERCENT` exported, `fileKinds`, `fileRoutes`
  and `fileTimes` in `buildApp`.

**Not in this slice:** closing a refused request and the test of each look of the stage (3 of 4), and the end of the
request at 45 s (4 of 4).

## Test plan
- `src/files/receive.test.ts`: the stage's rows and their order, the start checks, the place after a throw and after a
  failed read, an old sum, no work after the stage, the log of a full store
- `src/files/**`, app and logging tests (195 tests); typecheck

🤖 Generated with [Claude Code](https://claude.com/claude-code)
