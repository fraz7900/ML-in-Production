## T-056 J3: small points left from A6 and the join

Tests only, on top of J2. The one change outside the tests is a sentence in the comment on `read` in `files/kinds.ts`.

- 623, 650, 663: `receive.test.ts` stays green with a sign-in 0.9 s or 1.5 s slower. A hold that is not reached fails at once.
- 651, 723, 725: connections and gates that a test holds are given back when it fails, also when only some connections were got, in any order of failure.
- 660, 661, 662: the server's socket is watched from before the phone connects; counts are read after the sign-in has gone on; both askers of the sum have their key answer before the sum grows old.
- 671, 721: the upload's window is held between 50 and 60 s, it counts as no question and no download, and without a kind no receiver is made.
- 680, 722: the join test compares status, then text as true or false, so no answer prints bytes of the file.
- 712: the lower limit of the time of a stopped body is 250 ms, as the clock starts a little after the server's.
- 720: a second test lets the sum asked anew fail. All who waited hear it; a caller who comes only after that failure would ask a third sum.

For the reviewer to judge:
- The sign-in case of "goes no further" holds the sign-in once it has its connection: a wait for one ends by itself after 2.5 s.
- Stage and total limits in the tests with a hold are longer (4 s and more); assertions on the time of a cut keep their margin of about 1 s.
- Where the time of the body is measured, it starts once the place is taken.
- The two sum tests repeat their first lines rather than share a helper, so that the older test stays as it was.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
