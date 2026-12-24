# T-039: dress rehearsal of the joined version for the measured call

2026-12-24, 11:12 to 11:36 EST, head `0e59cda3` on `agent/T-039-measured-session`. Real Docker, LiveKit, backend,
Postgres, Redis and Metro; the phones were `data/measured-rehearsal/bin/adb`. No phone, no real `adb`, no program file
changed. Nobody else's phone test appeared at any time.

**Result: the ten runs do what they should.** Run 7 gave `overall: PASS` with stand-in lines. Nothing was left behind.
Before the person's call, three things need a decision or a line in the guide (see "Before the call").

## Runs
| Run | What was done | Seen | Left behind | OK |
|---|---|---|---|---|
| 1 | `--proof b` to Ready, checks, Ctrl-C (84 s) | Ready at 17.3 s. Bundle 200, complete, 9.3 MB, first build 4.7 s, test screen sentences in it. `/health` `{"ok":true}`, pairing script PASS, LiveKit 200. All listeners on 127.0.0.1, no UDP 5353. Clean-up 2.2 s | nothing | yes |
| 2 | to Ready, `kill -9` on the program, second start, `--stop` | nothing on the screen (137). Second start refused in 0.6 s. `--stop`: all `done` in 2.7 s, "unplug each phone once" | the two log readers, as `--stop` says | yes |
| 3a | two Ctrl-C while LiveKit starts, `--stop` | stopped in 0.6 s after the press; `--stop`: nothing to stop | nothing | yes |
| 3b | the same, earlier | stopped in 1.1 s; `--stop`: nothing to stop | nothing | yes |
| 4 | LiveKit started by hand, then the command | refused at step 2 in 0.9 s, LiveKit untouched; stopped by hand | nothing | yes |
| 5 | `--proof a`, one phone, Ctrl-C | Ready at 15.6 s; clean-up 1.8 s | nothing | yes |
| 6 | state afterwards against `state-before.md` | same containers, no `yaarian_e2e_*` database, ports the same, no process | see "Files" | yes |
| 7 | two real calls with Block, stand-in lines, Ctrl-C, `--show` | see below. `overall: PASS`; `--show` prints the same 55 lines; no serial, home path or token in the record; clean-up 4.6 s | nothing | yes |
| 8 | Ctrl-C at Ready, five starts, two busy processes (load 6 to 7, another agent's suites) | **5 of 5** last line "Everything this run started is stopped.", after 1.5, 3.2, 4.0, 2.5, 2.5 s | nothing | yes |
| 9 | real pseudo-terminal closed 25 s into the recording | all gone 4.8 s after the close; record whole, readers "ended by us", `end`: "ended by hand"; note `stopped` | nothing | yes |
| 10 | my own program on 8081, then the command | refused at **step 4** (14 s), after LiveKit and backend had started; both stopped again; phones only read; the other program untouched | nothing | yes |

The F-T-039-1747 case (last line missing) did not occur in these five starts. Five starts do not show it cannot.

## Run 7: how it was made, and its limits
- `stage.mts` paired two accounts and made real requests: ring, accept, End, ring, accept, Block. The app lines are the
  program's test world (`phone-world.ts`), written in real time, with End moved to 5:15.
- No media was sent. The stand-in only answered that the microphone was on.
- **My stage left out one line the real app writes** (`blocked`, on the blocking phone). I added it by hand nearly two
  minutes late. So the delay between Block and "The recording is complete" was not measured; the code says about 15 s.
- The first run 2 was spoiled by my own runner (it pressed Ctrl-C on the killed run's leftovers). Fixed; run 2 repeated.

## What the person sees, in order (run 7, from Enter)
| At | Screen |
|---|---|
| 0.9 s | `Step 1: check phones ... done`, `Starting LiveKit in Docker; this can take a while ...` |
| 0.9 to 12 s | nothing |
| 12 to 17 s | steps 2 to 6 `done` (the first time: "Installing the app on phone 1/2 ...") |
| 17 s | `Ready. Now tap Start on both phones.`, `Step 7: record the call ... (not measured yet). Press Ctrl-C to stop everything.`, `Recording into data/phone-runs/<time>.json` |
| 20 s after opening | only if no line came: `Phone N: no line of the app has come ... press Ctrl-C and start again.` |
| both apps ready | `Both phones are ready. Tap Call on one and Accept on the other.` |
| in a call, every 30 s | `Call 1: phone 1 connected 0:31, sound 1 s ago, reading 1 s ago; phone 2 ...` |
| start of call 2 | `... connected 0:01, sound never, reading never` (normal in the first seconds) |
| about 15 s after Block | `The recording is complete. Press Ctrl-C.` |
| Ctrl-C | `Stopping on Ctrl-C ...`, then about 55 lines of record and hints ending `overall: PASS`, `Give the orchestrator the file ...`, `Step 7: not measured yet (exiting non-zero so it is not read as PASS).` |
| + 4 s | `Step 8: ...` lines, `Everything this run started is stopped.` |

## Wrong, confusing or missing sentences
1. `Step 7: not measured yet (exiting non-zero ...)` comes right after `overall: PASS`. It reads as a failure.
2. `overall: PASS` is only the program's hint. Nothing short says so next to it; the sentence is 50 lines above.
3. **No sentence at all after Block if the `blocked` line never arrives** (Block failed, or the line was lost): neither
   "complete" nor "Not complete" (`phone-record-live.ts`, `afterBlock`). The guide must give a time limit.
4. `no line of the app has come 20 s after it was opened ... press Ctrl-C and start again` also reaches a person who is
   only slow to tap Start.
5. `Already stopping; please wait for clean-up to finish.` after ONE Ctrl-C (all five starts of run 8 and run 3b, busy
   computer). Not in runs 1, 5 and 7. It does no harm.
6. A closed terminal is recorded as `ended by hand`.
7. A run with no call prints many `!!` lines and "next time ..." advice. They mean nothing there.
8. In run 7 the hint says 62 readings for phone 2 where the table says "63 of 63". For the reviewers, not the person.

## Before the call
1. **The app file is not in this folder.** Either the command gets `--apk` (as below) or someone copies the file to
   `projects/yaarian/data/yaarian-debug.apk` here. I did not look at that folder. No native part of the app differs
   between the screens of the by-ear test (`81efe59c`) and these (`1a3f275c`), by `git diff`.
2. **This folder's `data/phone-runs/` already holds 21 records** of the script tests and the rehearsal. The person's
   record is the one the screen names. (The script tests write into the real `data/phone-runs/`.)
3. This folder must stay at this head, with the shared code built (it is). After any new checkout: `npm run build:shared`.

## Files
Left in `projects/yaarian/data/`: `phone-call-test.json` (`stopped: true`), `phone-runs/`, `phone-test-metro.log`,
15 `phone-test-livekit-*.log` (no token in them); in `/tmp`: `yaarian-phone-test-livekit.lock` and `.owner`.
Mine, in `data/measured-rehearsal/`: this report, `state-before.md`, `bin/adb`, `run_command.py`, `close_terminal.py`,
`stage.mts`, `fetch_bundle.py`, `list_dbs.mjs`, `placeholder.apk`, `logs/`, `state/` (`run_command_paths.py` is unused).

## The guide, ready to copy

---

# The measured call with two phones

**What you do:** one long call of a little over five minutes, then one short call that ends with Block. Exactly two calls.

**First:** connect the phones as in part 1 of the guide "The first try with two phones, by ear". Bluetooth off, no
headset, volume up, both phones charged and unlocked. Sit so that you do not hear each other through the air.

**Start.** In the Linux window, these two lines:

```bash
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-s4-3-computer/projects/yaarian
npx tsx scripts/phone-call-test.ts --proof b --apk /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-201-review-opus/projects/yaarian/data/yaarian-debug.apk
```

Wait for **"Ready. Now tap Start on both phones."** (about 20 seconds; longer if the app has to be installed).
Then tap **Start** on both phones at once. Allow the microphone if a phone asks.

**Until you are finished:** both cables stay in, both screens stay on the call screen, do not press Back or Home, do not
lock a phone, do not touch the speaker button or the sound settings. Hold the phone to your ear.

**The long call**
1. Wait until BOTH phones say **Ready**. Phone A taps **Call**, phone B taps **Accept**.
2. When you hear each other, and before the clock on the phone shows 1:00, **each of you taps "I hear the other side"**.
3. Keep talking in turns. Do not stay silent for long.
4. After the clock shows **4:30**, **each of you taps "I hear the other side"** once more.
5. Between **5:10 and 5:25** on the clock, **phone A only** taps **End call**. Phone B taps nothing to end.
6. **Is it silent on both phones?** Write it down. Tap **Close** on both. Then **wait 15 seconds**.

**The call with Block**
1. Wait until both say **Ready**. A taps **Call again**, B taps **Accept**.
2. Talk for about half a minute.
3. **Phone B only** taps **Block**. **Is it silent on both phones?** Write it down. Tap **Close** on both.
4. Do not touch anything. Wait for the line on the computer: **"The recording is complete. Press Ctrl-C."**
   - If it says **"Not complete"**, do what it says: leave the cables in and look at the phone it names.
   - If neither line has come after one minute, press Ctrl-C anyway and write down that the line did not come.
5. Press **Ctrl-C once**. A long list appears. **You do not need to read it.** The words "not measured yet" and
   "overall: ..." at the end are normal; other people judge the result.
6. Wait until you can type again. Then you may unplug the phones.

**Send to the orchestrator:** the name of the file in the line "Give the orchestrator the file ...", who heard whom,
whether it was silent after End and after Block, and every sentence you did not expect.

**If something goes wrong**
- "This attempt does not count", "has lost its port mappings": press Ctrl-C and start again from the top.
- "no line of the app has come": if you had not tapped Start yet, tap it and go on. If you had, press Ctrl-C and start again.
- A call drops, or you made a third call: press Ctrl-C and start again.
- The window was closed or froze: close the app on both phones, open a new Linux window, type the `cd` line and then
  `npx tsx scripts/phone-call-test.ts --stop`. Do what it says, then start again from the top. (The program normally
  tidies up by itself when its window closes; `--stop` then says that there is nothing to stop.)

---
