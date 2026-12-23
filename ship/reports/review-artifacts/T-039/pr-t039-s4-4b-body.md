# T-039 S4.4b: the text filter, and the last points before real phones

- **Filter:** the screen shows only known sentences of the LiveKit script, rebuilt from checked fields. The Metro file is filtered harder; lines with a long random-looking word are left out and counted.
- **Whose LiveKit:** a start by the tool first makes the container, notes its id with the owner token, then starts it. `--stop` stops only that container. The note now lies beside the lock file (one for the computer), not in one folder's `data/`.
- **Ctrl-C** ends the stop script only while it waits for a running start.
- A refusal of the script shows its cause and the way out for it.
- `phone-call-test.ts`: option and dependency types moved to `phone-call-test-types.ts` (own commit, moving only).

## Why not a label on the container
`compose up --no-recreate` starts an existing stopped container again, and a label is fixed when the container is made.
So a second run would carry the first run's token. Recreating would remove the old container, which the script never does.

## Known gaps
- If the tool dies in the instant before the start script takes its lock, `--stop` does not wait and LiveKit comes up afterwards. The next run names the command that ends it.
- The same container started again without this version of the script (`docker compose` or `docker start` directly, or an older copy of the script) keeps its id, so `--stop` of the unfinished run would stop it.
- If the note in `/tmp` is lost while the container runs, `--stop` leaves it and names the command by hand.

## What the filter does not catch
- A secret with no known key name that is shorter than 20 characters, or long but only letters of one case.
- Device or Bluetooth names other than "X's phone" forms, `device=`/`model=` values and common model names.
- Serials of phones that are not part of this run; names and handles written without `@` or `handle=`.
- Home paths that contain spaces after the first space, and private paths outside home folders.

It also removes more than needed: long identifiers drop their line, and four-part version numbers look like addresses.

## Not here
Tests for F-T-039-927 and 894 (S4.4c); measuring (S4.4d).

🤖 Generated with [Claude Code](https://claude.com/claude-code)
