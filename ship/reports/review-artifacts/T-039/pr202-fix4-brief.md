# #202 (T-039 S0, test LiveKit for the phones): one narrow pass, allowed by the human (D-301)

Branch `agent/T-039-s0-tcp-only`, start from head `0ba0cdbbc0364ddb64e10836846f8dc9ff42a3da`. New commits only, no amend, no force-push.
Exactly the open points: F-T-039-221 to 229, 241, 242. Findings with evidence: `data/reviews/pr202-astra-r1.json` and `pr202-opus-r3.json`; probes: `ship/reports/review-artifacts/T-039/pr202-astra-r1/pr202-probes.py` (all in the main checkout; they fail today where a finding is open).
Read first: `git show 20615d72:docs/project-map.md` (calls and test tools).

Read-back first: answer the five lines (goal; larger feature; what must not be touched; what depends on it; what you do not know) and STOP until you get an answer.

## Scope
Only `scripts/phone-test-livekit.sh`, `scripts/e2e-media.ts`, `scripts/e2e-media-tcp.test.ts`, `apps/mobile/__tests__/phoneTestLiveKit.test.ts`, and the comment in the compose file if a name changes. Not `e2e-media-tcp.ts` unless point 5 needs it (say why), no package, no other test, nothing of the shared `yaarian` project. No existing assertion is weakened or removed; if a rule below contradicts one, STOP and tell me.

## 1. The helper script
1. **221, IDs without `grep`.** Decide from the raw text of `docker ps`: empty = nothing runs; exactly one full ID of 64 hex digits = that one; anything else = error. The same function for `find_running` and for the look-up after `up`.
2. **222 and 223, whole values.** Let Docker print each compared value as JSON (`{{json ...}}`), so that a line break inside a value cannot disappear or start a new line, and compare the whole text: both labels, the image, the state, and every environment entry on its own line. Exactly one entry may begin with `LIVEKIT_CONFIG=`, and it must equal the expected one completely. Never print a value of the environment.
3. **225 and 241, two starts at once.** `start` takes a lock (`flock -n`) before it looks for a running container and holds it until its last check is done. If the lock is taken: message "another start is under way" and exit 3, nothing changed. The lock file is `/tmp/yaarian-phone-test-livekit.lock`, opened for appending, so that two checkouts share it; an environment variable may name another file for the tests. Exit 3 now means "another run is running or starting": update the header comment.
4. **226, free port.** The Node probe answers with its own two codes, for example 10 = free and 11 = taken. Every other code, 0 and 1 included, is an error and nothing is started.
5. **227, warning.** The "do not share" line is printed as soon as the log file may exist, also when saving or scanning it fails.
6. **242.** If `data/` cannot be created, say so in the script's own words and do not stop the container.

## 2. The TCP check (`e2e-media.ts`)
1. **224a.** On each side that has statistics: at least one transport, and every transport names a selected pair that is present in the same list. A missing, empty or unknown one is a failure.
2. **224b.** Audio counts only when its `stream.transportId` belongs to such a transport. During the tones the checked pairs must have grown, in each direction, by at least the bytes the audio streams report (`bytesSent`, `bytesReceived`; field names from `@livekit/rtc-ffi-bindings/proto/stats_pb.d.ts`). Allow a small difference between two counters read at slightly different moments; give the number a name and a reason from the real runs.
3. **229.** Compare growth pair by pair: a pair that is new counts from zero, a pair that is gone counts nothing. If a pair of the first look is gone, rule 224b cannot be applied; then require growth on the selected pair in both directions, and write in a comment what that no longer proves.
4. Every pair that is nominated, selected or has carried bytes must still be TCP, loopback and on the expected port.
If the real SDK does not fill one of these fields, STOP and tell me with the printed statistics. Do not loosen the rule yourself.

## 3. Tests, red first (228 and all of the above)
- The reviewer's probes become tests in the first commit.
- Each broken copy that survived must now be caught: a config that only starts right; the exit code of `inspect` and of `docker port` ignored although the output looks right; the tone verdict removed; the local protocol check removed; the byte growth check removed.
- The fixtures get independent numbers for pairs, transports and audio. Today one number feeds all three, so a wrong comparison cannot show.
- Two starts at once with the double: one OK, one exit 3, and the container is started once.
- `stop` creates `data/` in a fresh checkout.

## 4. The real run
`start`, `check`, three complete `e2e-media-tcp` runs, a second `start` while it runs (exit 3), `stop`. Print for each run the growth of the checked pairs beside the bytes of the audio. Copy the output without addresses, tokens or IDs of people into the PR text. Never touch the shared containers `yaarian-*-1`. Leave the test container stopped, as before; do not remove it.

## Finish
- Typecheck, lint and one Jest process may run at the same time. Then `bash scripts/check.sh`, on its own.
- Broken copies in a scratch folder, a few side by side; list which test fails for each.
- PR text through a file. Push WIP at least every 30 minutes. Finish with a message to me: head, results, open points.
- Never delete files (own scratch only with `agent-scratch-clean`). A command blocked by dcg is reported with its code; a blocked git command is reported and you WAIT, it is not replaced by anything else. No `git fetch`. Nobody pushes to `main`.
