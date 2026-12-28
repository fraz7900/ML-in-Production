test: one world of twelve people for the model test (T-052 S7, 2 of 3)

`safety/erase/test-s7-world.ts` (323 lines). Tests only, no product code. Needs slice 1.

- Twelve people in the running app, acting over its real routes: requests, friendships, messages, consent, block, unfriend, suspend, delete, friend calls, invitation codes.
- Rounds of the real job with `ERASING=all`, repeated until no row changes. A round can also wait for the clock.
- Before and after erasing, every write route between a pair is tried: it is refused or writes nothing (a report and a block may write only what is theirs).
- Stubbed: the room service (it can stay silent or stuck) and the rate limiter. The version 3 consent routes are switched on in the test's configuration.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
