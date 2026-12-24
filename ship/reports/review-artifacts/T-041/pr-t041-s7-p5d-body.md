T-041 S7 P5d: what holds the machine of the person who is asked (two stacked slices)

## What this brings for users
Nothing yet. No behaviour changes.

## P5d, `agent/T-041-s7-p5d-tests`
- `__tests__/practiceAnswerHolds.test.ts`: the faults of F-T-041-2203, 2214 and 2223 that left the tests green now turn one red.
- One list "What P6 must keep" in the head of `answerMachine.ts`, below (F-T-041-2222).

Two faults are not tested, because nothing can meet them now:
- `block-tie` (2203): a block has no time any more; it is remembered for the run.
- `late-joined-ignored` (2214): `joined` cannot come with no join out. A refused join is never followed by it, and a busy slot no longer takes a join back.

Faults that turned a test red: block forgets others; heardAt not the newest; block hides a text; join beside ringing; limit hits a taken call; limit overwrites a text; an accepted read told as open; close in any step; a refused read ends; pauses of the read kept; Cancel closes a text; Cancel while reading waits; late accept forgotten; read without a call goes on; online sends only the last; late foreign accept stops the decline; refused accept declines; unreadable read gives up; unreadable decline repeats.

## P5d2, `agent/T-041-s7-p5d2-random` (on top)
- `__tests__/practiceAnswerRandom.test.ts`: 800 runs with fixed seeds against a small model of the server and the runtime, about 2 s. Every fourth run is calm (nobody disturbs a yes), so that an endless wait shows.
- It holds: no yes without a tap on that card, never two joins, an End only for a call this session accepted and never joined and never after `joinOver`, no card of a blocked person, everything ends by itself, the asker's wait is bounded (20 s, or 45 s once a join is out). It also checks that joins, texts, Ends, `joinOver` and refusals did happen.
- Faults that turned it red: each wait starts 10 s anew; no safety net; joins beside another call; over sends an End; limit does nothing; joined ignored; another phone's call ended; the clean-up timer does not send again.

## What P6 must keep
1. `accept`, `readCall` and `end` have no time limit of their own: each gets one of 10 s and then answers `failed`. The accept is aborted on the `limit` timer of a yes that is still wanted.
2. After "Cancel" or a block the accept on its way is not aborted, and its `limit` timer keeps running.
3. A timer set again replaces the one of the same name and request, for every name.
4. `join` is answered at once and in order: false gives `joinRefused`, then `callSlot`. After true exactly one of `joined` (only when connected) and `joinOver`. `joinPractice` on a call read as ended calls `onOver` before it returns false: report `joinOver` first.
5. An `end` for a call whose join is out also takes back the slot that `joinPractice` made.
6. `now` and `startedAt` come from one clock that never goes back.
7. `callSlot` describes other calls only; the call's screen counts as `talking` until closed.
8. Each reply goes back under the name of its effect: `readOne` as `read`, `readAfter` as `readAfter`, a failure with that `of`. One read of one kind for a request at a time.

## Results
At the head of P5d2 (`97c179c4`): all app tests 172 of 172 suites (2422 passed, 10 todo); lint, typecheck and `scripts/check.sh` pass. No backend suite was run.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
