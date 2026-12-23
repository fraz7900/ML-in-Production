# T-039 S4.3: one command on the computer that starts and stops everything for the phone test

Part of: two Android phones hear each other (T-039, `docs/project-map.md` section 4). Design, accepted in D-293: `t039-s4-harness.md` in this folder;
section 3 (steps, table, ports) and section 6 (privacy) are the specification. **Where this brief differs, the brief wins.**
Branch `agent/T-039-s4-3-computer`, stacked on `agent/T-039-s0-tcp-only` (#202). One PR, about 400 changed lines, tests included.

## Build, under `projects/yaarian/scripts/`

`phone-call-test.ts`, started with `npx tsx scripts/phone-call-test.ts --proof a|b` and `--stop`: steps 1 to 6 and 8 of the table. Step 7 (watch and measure) is S4.4: here it
is one function that gets the running parts, waits for Ctrl-C and returns "not measured yet"; the exit code then is not 0, so that nobody takes it for a PASS.
Split it into small files by job (phones, servers, clean-up), each with its own test.

- **The rule for clean-up:** every start puts its own stop on a list BEFORE it begins. The end, a failure at any step and Ctrl-C (also twice, also during
  clean-up) run that list backwards, each entry once; one failing entry does not keep the others from running. Nothing is stopped or removed that this run did
  not start. A leftover is named, with the command that ends it.
- **The note for `--stop`** (git-ignored, under `data/`): process ids WITH their start time, so that a reused id is never killed; ports; the database name. No serial, token or key.
- **Phones:** serials stay in memory and are never printed, also not inside an adb error: adb's text is replaced by a fixed sentence. The phones are "phone 1" and "phone 2".
  States: none, `unauthorized`, `no permissions`, `offline`, too few, too many; each has one plain sentence that says what to do (design, section 3).
- **`adb reverse`** for 3000, 8081, 17880 and 17881, with `--no-rebind`; remember which ones were added; remove only those.
- **Servers:** `phone-test-livekit.sh`; the backend through `withBackend`, which gets an optional options argument (LiveKit address, warm-up, ring time, token time); its
  defaults and every existing caller stay as they are. Values: D-293. Metro: `--localhost`, with `EXPO_PUBLIC_CALL_HARNESS=1`.
- **The app:** the path of the APK comes from an option or `data/yaarian-debug.apk`; compare its SHA-256 with the one in the design and print a warning if it differs. Install only
  if the app is missing. Never uninstall, never clear the app's data.
- **Output for a person:** one line for each step, "what I do" and then "done" or "failed: what to do now". No stack trace, no raw output of adb, Metro or docker.

## Tests first (red, then green)

With doubles for adb, docker, Metro and the backend; no sleeps, no real phone. CI must run them: like `phoneTestLiveKit.test.ts`, through one jest file in
`apps/mobile/__tests__/`. No `package.json` changes.
1. For each step 1 to 6: a failure there stops exactly what was started before, in reverse order, once.
2. Ctrl-C during each step, and a second Ctrl-C during clean-up.
3. The complete list of adb and docker commands of a good run is compared exactly, so that any extra verb (`uninstall`, `pm clear`, `rm`, `kill-server`, `reverse --remove-all`) fails.
4. No output line and no note holds a serial, a token, the development key, a handle or an address other than 127.0.0.1: feed doubles that print such values.
5. `--stop` after a crash; with a reused process id; with no note.
6. The defaults of `withBackend` are unchanged.

One real run without a phone is allowed: it must stop at step 1 with the right sentence and leave nothing behind.

## Limits

No change under `apps/mobile/src`, `packages/shared`, the server or `infra/`; no new package; no Gradle. Containers only through `phone-test-livekit.sh`; never the project
`yaarian`. No delete except the run's own database (as `withBackend` does today) and your own git-ignored scratch with `agent-scratch-clean`; no `dcg allow-once` and no way
around a dcg block. Nobody pushes to `main`, force-pushes or deletes it. Open the PR (not a draft), say that it is stacked on #202, do not merge.
