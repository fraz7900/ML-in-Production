feat(yaarian): an upload's request ends after 45 s (T-056 A6b, 4 of 4)

- The connection of an upload is cut 45 s after its stage began, also when its answer waits behind an unread one. Work
  that has begun settles by itself and keeps its place until then.
- Tests for a late head, for a phone that leaves before the sign-in, while the stage waits and after the answer, and for
  the second look on the store's 401.

## Test plan
- `src/files/**`, admission, app, auth, stop, upgrade, socket, delivery, talk and README tests (54 files, 1046 tests);
  typecheck, lint
- No full backend run.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
