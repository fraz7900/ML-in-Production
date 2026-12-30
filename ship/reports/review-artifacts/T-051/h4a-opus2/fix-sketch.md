# Proposed fixes (review only; nothing in the slice was changed, and these were not run)

- F-T-051-964, `cancelled()`: hold this one message by a BEFORE INSERT trigger on `messages` that calls `pg_sleep`, made
  as admin in the run's own database and dropped afterwards; then cancel it. `cancel-phase.mjs` shows that Postgres then
  has the value. Red first: the scratch set in `pg/`.
- F-T-051-1070, `backendStopped()`: right after `const stopped = set(["stop", "backend"]);` add
  `stopped.catch(() => undefined);`, as `held()` does for `done`. Red first: PROBE=stopstop.
- F-T-051-1071, `call()`: put `JSON.parse` in a try; on an error resolve `{ status: response.statusCode, json: {} }`.
  Red first: `case.mjs image badjson`.
- F-T-051-1072, `cutShort()`: measure from the sending of the message, not from the command. `held()` notes
  `sent: Date.now()` just before `say()`, and `cutShort()` also asks that the reply came less than 11 s after `sent`
  (the server's limit is 12 s). Red first: PROBE=limit.
- F-T-051-1073, `forms()`: also the hex with a space between the bytes and the list with ", ".
  Red first: `bytes.test.ts`.
