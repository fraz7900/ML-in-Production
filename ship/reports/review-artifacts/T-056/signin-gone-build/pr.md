fix(yaarian): sign-in lets go of a phone that has left (T-056, D-610)

## What
A sign-in that waited for a database connection and whose phone has left in the meantime now gives the connection back
before `BEGIN`. The signal of the request is handed from `admitAuthenticated` to `lookupSession`. Once `BEGIN` is sent
nothing changes. No limit, log line or reply to a connected phone changes.

## Why
Measured on this computer: at 3 000 a second, phones that connect and leave used up the sign-in connections (11 of 49
ordinary requests refused); giving the connection back at once removed it (0 of 49, tried in memory; this repair is
to be measured again). D-610 asks for it before `FILES=on`.

## Limits
- Phones that stay are a separate question.
- While an events-socket upgrade waits, only a reset is heard, not an orderly close.

## Test plan
- [x] `auth/session-gone.test.ts`: A, B and E red without the repair, green with it; C and D green both ways
- [x] typecheck, lint, 352 tests of the sign-in and admission files
- [ ] full run (orchestrator), Opus and Astra review (`auth/**`)
- [ ] the 3 000-a-second window against this repair

🤖 Generated with [Claude Code](https://claude.com/claude-code)
