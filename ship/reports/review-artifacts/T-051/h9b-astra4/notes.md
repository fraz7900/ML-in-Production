# T-051 H9b Astra delta review, 2026-12-30

Reviewed 83cf89fe1275099fa1170b3409681a69d4f6c54e..1fee35079ff837a922d9b9d7e10ab44c2550ca9f. The test commit 5b95f7914 precedes the code. No tracked edits. All runs used lock b. From the worktree root the independent reproductions are

```
flock -w 7000 /tmp/yaarian-tests-b.lock python3 -B -u data/h9b-review4/overlap.py
flock -w 7000 /tmp/yaarian-tests-b.lock python3 -B -u data/h9b-review4/early.py
flock -w 7000 /tmp/yaarian-tests-b.lock python3 -B -u data/h9b-review4/delta.py
flock -w 7000 /tmp/yaarian-tests-b.lock python3 -B -u data/h9b-review4/mutations.py
```

These import the prior programs from the paths specified in the brief. Run one at a time. The first two assert the required behavior. The mutation driver prints RED for each detected fault. All copies and local fixtures are temporary. The project lock /run/lock/yaarian-set-rev9-astra4-look.lock stays empty. /run/lock/yaarian-server-look.lock already existed and stays empty.

## Scope and adaptations

* delta.py uses review.py extra unchanged, with paths and configure defaults redirected, including its two 30-signal trials and 600000-comment case. The original giant first file would never reach the old probe barrier, so I tested accepted sizes separately. Modes 400, 600 and 700 worked at 229 and 9999 bytes. 10000 and 10001 bytes failed with only settings not ok. Modes 640 and 604 failed at every size. The 9999-byte second file sometimes passed both checks when started at waiting.js. overlap.py makes the timing repeatable by observing the final HTTP call with 35 ms response time, without modifying the look. All four small controls got lock not ok. Both runs per timer with the padded file instead duplicated all calls.
* probe.py early and signals ran with paths and project name rebound. Its extra “repaired copy” now redundantly replays an early TERM, so only its head counts. Zero lost in 500 short trials. In 150 end-of-job trials every zero had all three calls and no live helper remained. The independent neighbor survived. The additional DEBUG checks cover both timer programs. Before trap installation Bash died by TERM. Lines 169, 172, 173, 174 exited 143 without requests in the undelayed schedule. Lines 175–178 kept the completed job’s 0 with all calls. Stopping our own timer briefly allowed two separate signals to interrupt both waits. Both returned 143 and released both locks.
* mutations.py uses faults.py attempt on selected cases, one temporary copy per change. I isolated the extra helper row and used a two-second lock hold to compare the retry on and off. Reverting the trap guard alone remained green because the old attempt to signal an empty PID fails silently and the pending replay still works. Removing the replay alone failed. There was no weakening of the previous rows or stand-ins relative to 83cf89fe1. The service regained the body, no existing assertion disappeared, and the retry still rejects the two prior default-project faults.
* Timing caveats include the early case, a possible 60 s default lock collision and the new second-file check sharing the original 15 s waiting.js gate. Its separate two-second limit is intentional. The full overlap case took 162 ms here. A scheduling pause is a controlled experiment, not an observed spontaneous failure of the suite.
* My first import of review.py retained its original Python default argument and wrote the previous round's zero-byte “look file” fixture. I verified its exact 225 generated loopback bytes and timestamp before restoring it to zero bytes (restore.py is a one-time audit record, do not rerun it). I verified mode 600 and zero bytes again. The corrected harness binds that default explicitly. I also handled a disappearing process during /proc lookup and corrected the DEBUG line number hook before repeating the probes.

From projects/yaarian under the same lock, npx --no-install tsx scripts/look.test.ts passed 16/16 in 207.83 s and npm run typecheck exited 0. No real containers, external monitoring services, full suite, installs, or clock or resource changes.

npm run lint exited 0. In early.py the marker verified delivery at each chosen point. With both timers, TERM on line 169 or 172 without a delay gave 143 and zero calls. Sleeping 400 ms in the parent hook at 172 allowed all calls in all four cases and the wrapper exited 0. The timer and look were unchanged. The earlier 1190 and 1200 are the same behavior, retained at their respective original severities.
