feat(yaarian): taking a file in, switched off (T-056 A6)

The one way by which the bytes of a file reach the store. No route of the server uses it: the list of kinds is empty,
`FILES=on` still does not start, and nothing a person can notice exists.

- `files/receive.ts`: a feature gives the kind, the route, the target and the answer. Its own scope reads the kind's
  content types and no other.
- One stage before the body, 5 s: type, length, size and key; sign-in inside `admit`; saved profile; 10 tries a minute;
  room in the store unless the key is known; a place.
- One place for a person, four on the server, freed once, by the end of the work.
- At least 20 kB/s after the first 3 s, on this request's body. A refusal closes the connection.
- Small changes beside it: `Kind.types`, the `uploads` limit, `OTHERS_END_PERCENT` exported, `fileKinds`, `fileRoutes`
  and `fileTimes` in `buildApp`.

**Not in this slice:** the end of the whole request at 45 s (A6b).

## Test plan
- `src/files/receive.test.ts` on a real port and a real database
- `src/files/**`, `files-off`, `files-switch`, admission, app, suspension, stop, upgrade and socket tests; typecheck; lint
- No full backend run.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
