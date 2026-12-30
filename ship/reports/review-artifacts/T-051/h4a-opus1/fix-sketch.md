# Proposed fixes (review only; nothing in the slice was changed)

## F-T-051-960: the caller's address
Give every request a loopback address of its own and mark it. `caller-address.mjs` shows that the server then sees that
address (`127.77.113.42`), on the network the set really uses (127.0.0.1):

    const caller = mark("caller's address", `127.77.${randomInt(1, 255)}.${randomInt(1, 255)}`);

`fetch` cannot choose it, so `call()` needs `node:http` with `localAddress: caller` (as `upgrade()` already uses
`node:http`). `upgrade()` gets the same option. Red first: the plant `unseen` in `image/index.js`.

## F-T-051-961: account ids
In `signUp()`: `mark("account id", id)`.

## F-T-051-962: forms
In `forms()`: add the hex of the value and the decimal list `[...Buffer.from(value)].join(",")`; mark both addresses of
`Forwarded` by themselves; for a session key also mark its first part (for example 16 letters). `forms.test.ts` has the
cases, red today. Splitting over two lines and percent-encoded letters are unlikely: say so in the README or leave out.

## F-T-051-963: the stop
In `held()`, the statement that is started and not awaited needs a handler at once:

    const done = psql(...);
    done.catch(() => undefined); // a stop refuses it; the next command of this check then ends the check

Repeat with: STOP_MESSAGE=8 node --import tsx --import ../../data/h4a-review/stop.mjs scripts/try-server-logs.ts <image>

## F-T-051-964: more kinds during an outage, and a statement that Postgres refuses
`busy()` also sends a sign-up, a bio and a report. One held message is cancelled with `pg_cancel_backend(pid)`: Postgres
then refuses a statement that holds a private value.
