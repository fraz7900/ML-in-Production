# T-051 srv5 Astra delta review

PASS at d59220e1f367bd2d9e7d02ea3d7aaa302fb7f092 against 69288bf9b08b52171e3814ee2a37273ca238247b. Only j5a-together.test.ts and staff/clean-text.test.ts changed. No other assertions weakened. See findings.json for two MINOR limits.

Run from the worktree root with Node 24, existing dependencies and built shared package. The db step uses local Postgres and Redis and creates and drops yaarian_srv5bs_test. Vitest uses one worker and both caches off. All substitutions live in a Vite transform for one run. The controls use the original close and original framing algorithm.

```
python3 data/srv5b-s/run.py db
python3 data/srv5b-s/run.py timing checks
python3 data/srv5b-s/run.py compare
(cd projects/yaarian && node ../../data/srv5b-s/sizes.mjs)
python3 data/srv5b-s/verify.py
```

Both files passed all 25 tests. The initial sandbox blocked Git in Vitest (old.log and oldshown.log). Use compare-*.log for the successful comparison run, which could read the prior test. The mutant in compare-oldshown.log was stopped externally after 22 seconds, so no completed assertion is claimed. No full backend or end-to-end run.

F-T-051-685 is fixed for the original Error probe. Both 601 variants still accept their expected failure. In reject.log and stall.log all four cases failed on the second close and still completed two proxy and four database cleanups. control.log passed all four.

timings.tsv pairs each run with one-minute load averages. Logs include five- and fifteen-minute averages too. Busy trials used core 15 with three additional CPU-bound processes. All ten plain and ten busy trials passed. Ten short rounds have the same total length as one long round. Multiplying the long time by ten and dividing by the ten-round sum gives about 10 for linear work and 100 for purely quadratic work. Removing WINDOW scored 39.87 at load 7.82. A small quadratic component can hide in the total. No guarantee against false failures follows from these trials. Process CPU includes runtime threads and garbage collection, so unequal overhead can move the ratio. At the measured durations (over 116 ms CPU per batch), microsecond rounding is negligible. A coarser platform clock was not simulated.

sizes.tsv compares rendered output for U+202E runs and records one measurement each. Chat and report limits are in packages/shared/src/chat.ts and safety.ts. A local note is framed before validation at services/backend/src/staff/decisions.ts lines 277–281. The checks and measurements describe this machine only.
