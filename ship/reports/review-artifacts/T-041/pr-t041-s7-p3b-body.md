T-041 S7 P3b: the asker's machine, waiting and the yes

## What this brings for users
Nothing yet. The machine is used by no screen or runtime, and `PRACTICE_SCREENS_ENABLED` is off.

## What changes
`practice/askMachine.ts`, on top of P3a, rules 5 to 8 of the plan (2.1):
- when to read: after 5 s, every 10 s, 2 s after the length is over, ten times every 2 s, then every 10 s; one read at a time, at once at `online` and `foreground`;
- the clock never ends a request, and the length is counted from when this run first met it;
- a final word stays, in any order of event, reply and read;
- a yes also counts after the time is over and is joined once; a busy phone is waited for 10 s;
- a friend's ring: closed during a call ends silently; closed during a ring is shown only if that ring is declined or runs out.

## What P4 must keep
- `callSlot` describes the phone's **other** calls only, never the call of this request. Otherwise joining would look like a busy phone.
- A yes that cannot be joined within 10 s because of a friend's call ends silently.
- `joined` means connected; `joinRefused` is the token's 403 before that.

## Limits
- "Cancel" while sending or waiting does nothing until P3c. "Close" at an ending works.
- A 409 `conflict` only shows a refusal (rule 11 is P3c).

## Tests
New `__tests__/askWaiting.test.ts`. Deliberate faults, each turned a test red: first read after 10 s; no fast reads; delay not held to 10 s; two reads at once; not-found goes on; the clock ends the request; length counted anew; a later word wins; a yes joins again; no yes after an ending; joins although busy; no join when free again; busy before the join is done; ending shown in a call; accepted ring still shows.

## Results
Typecheck, lint and `scripts/check.sh` pass; the `ask` tests and `surface.test.ts` pass. The full app run is made once, on P3c's head.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
