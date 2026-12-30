# T-051 H9b · Astra · 2026-12-30

Reviewed 1da102c60..83cf89fe1 on the detached head. Run from this worktree's root with lock b, one command at a time. The `checks` command runs the real and probe modes successively alongside the fault tests, then lint. Each mode can also run on its own. Use the programs only on this machine with the local images and ports reserved as in the brief.

```
flock -w 7000 /tmp/yaarian-tests-b.lock python3 -u data/h9b-review3/review.py checks
flock -w 7000 /tmp/yaarian-tests-b.lock python3 -u data/h9b-review3/review.py extra
```

From projects/yaarian under the same lock, `npx --no-install tsx scripts/look.test.ts` passed 15/15 in 209.58 s and `npm run typecheck` exited 0. The use of a five-second holder in the settings lock test can produce a false red if the next process is delayed that long. The 590 s restart row has around ten seconds of margin, the overlap row has its required two seconds and must also release the first gate before 15 s. The 42 s timer leaves about 3 s of scheduling margin against the 45 s assertion. The new default-project test shares /run/lock/yaarian-server-look.lock with other default-project runs, including suites on lock a. These are possible failures, not failures seen in the unmodified suite.

## 1117 comparison against 926e6d63b

I read the complete test diff. No earlier behavioural assertion was lost beyond the changed requirements.

* All-well still checks status, stderr, exact calls, GET, body, header names, every printed line, no secret on argv and both exact ordered exec commands. Project-specific tests use a generated name and validate all inspect, exec and log targets. The default name also runs on its own. The new receiver counts extra /secret- paths including the redirect target.
* The old failure rows still compare exit, stderr, exact failed lines and exact remaining calls. This includes 255 MB, erasing=off with no result, 124 with the good urgent line inherited from the fixture, all log words and the about_reader case. The latter now has a final LF so the count alone makes it fail. Memory 256 moved from pass to fail under the strict threshold. Disk fixtures use the new one-column format. Settings moved from environment to file. Restart ages now start at case setup.
* All four permitted exceptions remain. All five service cases retain the failed-call check, other calls and time bound. Both old hang cases retain status, stderr, precise bad lines, calls and the 45 s bound. The Docker-only row still requires memory to succeed. The combined hang and unbounded date are additional rows.
* The marked-value check still covers stdout, stderr and calls. Overlap now waits for waiting.js, replaces the script and checks the second process alone against two seconds, then checks the first and all calls. The harness no longer closes each listener immediately, which is a resource difference rather than an assertion. All listeners are unreferenced.

## Scope and timing

All 15 functions used inside the fresh Bash are named in declare -f. main restores stderr suppression, nounset, pipefail, LC_ALL=C, defaults, counters and thresholds. The project is validated before constructing its path. No external path to the internal entry remains via --clean. The timeout child leads its own group in ordinary operation. Inner --foreground keeps its children there. Negative group kill targets that ID, not the wrapper's process group. I did not induce PID reuse after wait, which would require the job's group to be completely gone and that numeric ID reassigned before kill.

Machine budget = 5 ready + 3 × (2+1) inspect + 2 × (2+1) info and df + (2+1) free + (5+1) logs + 5 ping = 34 s. Server budget = (15+1) waiting + 5 ping + (13+1) erase + 5 ping = 40 s. Inner container limits are nested. Expired commands can suppress their own ping, so these sums are conservative for timed operations. Setup, date, stat, flock, awk, cmp and scheduling are not independently bounded by the sums. The outer timer starts after shell setup and allows 42+1 s. No absolute guarantee under arbitrary descheduling.

## Observations at the reviewed head

* Lint exited 0. No package changes or install. No repo-wide checks, real reminder provider, stress on host resources or clock changes.
* Compose project yaarian-set-rev9-a3 used ports 58921–58924, the try override, verified tmpfs Postgres data and --pull never. From / with PATH alone the healthy and recovered looks exited 0 with all three calls. With Redis stopped exit 1 reported ready, redis and call_well not ok and only urgent and erasing arrived. Requests had only Accept and Host. No stderr. After down, docker ps -a and docker network ls filtered to this project were empty. UID 1000 and then UID 0 twice obtained the locks in a private networkless container. Empty lock /run/lock/yaarian-set-rev9-a3-look.lock stays. The default-project case also uses pre-existing /run/lock/yaarian-server-look.lock. Temporary settings are empty.
* With uutils and GNU respectively, TERM after date started returned 124 and 143. Two rapidly sent TERMs returned 143 and 143. They can coalesce. I did not independently measure the underlying job status for that race. With no TERM sent from outside, both reached exit 124 at 42.029 and 42.044 s. No live resistant helper remained and both locks could immediately be taken in all six cases. An unrelated sleep survived. TERM just after a successful wait (DEBUG hook at 174 or 176) retained 0. The simultaneous slow success case slept 1.8 s per short helper, 4.8 s per curl and logs, 14.8 and 12.8 s on the two Docker execs, all three calls in 37.279 s.
* The first five historical mutants were all caught. Wrong inspect name failed all well. Accepting erasing=off alone failed each thing. Three seconds added to no_lock failed a second look at 3.01 s. Removing the logs and erase deadlines separately failed the isolated first row of what hangs at 42.02 and 42.03 s.
* My three mutants were each applied alone and restored in the scratch copy. Omitting --disallow-username-in-url failed all well. Using a failed numeric clock failed each thing. Omitting flock -n 9 survived 15/15 in 209.71 s. The probe mode checks the missing property with another small file while the same project is locked. Both refusals (same and different file) took 9 ms on the unmodified script.

## Failing tests in extra mode

Run the second command above. The final assertion reports all three failures for each timer. URL controls first refuse both forms of userinfo, no well request. I initially checked for a free lock too soon after the inherited-option failure. The saved driver waits for the four-second helper to finish before continuing.

* 1200. Watch only the spawned wrapper's SigCgt bit for TERM, send one real TERM as soon as it is set. First try for each timer returned 0 with readyz and all three pings after cancellation. Independent deterministic schedules in probe use a Bash DEBUG hook to deliver TERM before line 169 or 172. Same outcome. The signal handler runs with job empty. Handle cancellation before launch and recheck pending cancellation just after recording the PID. Reap to completion even if further signals interrupt wait.
* 1201. Same TERM after a resistant date starts, but with SHELLOPTS=errexit inherited from the caller. Both wrappers exited 143, the helper was alive 100 ms later and the immediate clean retry returned 1 with lock not ok. Default controls had no surviving helper and retries returned 0. Reset errexit in the outer shell and handle nonzero waits explicitly before cleanup.
* 1120. Once the first look is in waiting.js, launch another using a different private settings file for the same project containing 600000 comment lines. The first sleeps 0.65 s there. Second exits 0 after 1.769 / 2.709 s, and every request arrives twice. This is the original delayed lock acquisition with distinct inodes. Normal small files and the original large same-file test pass. A stable instance identifier available before parsing, or an early shared lock for a single-set host, avoids this race. The latter may serialize unrelated sets.
