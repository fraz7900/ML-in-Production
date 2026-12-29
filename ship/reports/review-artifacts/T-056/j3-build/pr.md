## T-056 J3: small points left from A6 and the join

Tests only, on top of J2. The one change outside the tests is a sentence in the comment on `read` in `files/kinds.ts`.

- 623, 650, 663: `receive.test.ts` stays green with a sign-in 0.9 s or 1.5 s slower. A hold that is not reached fails at once.
- 651: connections and gates that a test holds are given back when it fails.
- 660, 661, 662: the server's socket is watched from before the phone connects; counts are read after the sign-in has gone on; both askers of the sum have their key answer before the sum grows old.
- 671, 680: the missing assertions, and the status before the body in the join test.

Changed on the way, for the reviewer to judge:
- The sign-in case of "goes no further" holds the sign-in once it has its connection, instead of holding both connections: the wait for one ends by itself after 2.5 s.
- Stage and total limits in the tests with a hold are longer (4 s and more); assertions on the time of a cut keep their margin of about 1 s.
- Where the time of the body is measured, it starts once the place is taken.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
