# T-052 S5 (friend calls by 50): notes for its brief, collected from the reviews

- F-T-052-1240: a transaction that deletes several calls can deadlock with the clean-up of old reports (`40P01`). Short lock limit and a new try after `55P03` and `40P01`, or one call per transaction. The S2a reviewer's schedule can be taken over: `e6-s2a-r2-opus/locks.probe.test.ts`, group L3.
- Deleting a call can meet `23503` while `room_cleanup` still names it: such a call is not taken yet.
- F-T-052-1280, REQUIRED before the first call is erased: the token door answers an old call about a millisecond later than an unknown id (two reads instead of one), so somebody who kept the id could tell "still there" from "erased", and so perhaps a suspension from a block. Read `known` in the first statement of `mintPrecheck`; measure again with `e6-t2-r1-opus/time.probe.ts`.
- A late `call.expired`, `call.ended` or `call.missed` event after a long stop of the server can still name an old call (as before T2): look at it once, S5 takes only calls that are over and settled.
- `deletionTexts.ts:16` names only message and bio as copies in a report, not the four call facts (S5 or S6).
