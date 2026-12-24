T-041 S7 P4a: the asker's runtime, requests and timers

On the merge of P3f (`6f08f336`) and P2c (`a6dbe3f0`). Nothing creates this runtime: nothing is shown, no request goes out. `PRACTICE_SCREENS_ENABLED` stays `false`; the factory that reads it comes with P4b.

## What is added

`practice/PracticeRuntime.ts`: the machine's `post`, `readOne`, `readList`, `cancelRequest` and timers as requests and timers; replies, failures, the two request events, `block.applied`, `online` and `foreground` as inputs; one answer for each effect; a clock that never goes back; the door for the screens and one snapshot without a text; no log line. `endCall` and `join` do nothing yet (P4a2).

## The door

`ask`, `cancel`, `retry`, `dismiss` ("Close" at an ending: `close` is the session scope's and ends the runtime), `cancelOpen` ("Cancel it"), `snapshot`, `subscribe`.

## Checks

18 tests of the runtime and surface; typecheck, lint and `scripts/check.sh` pass; the deliberate faults that apply to this part each turn a test red, but one: an answer taken after `close` changes nothing that can be seen, because the reset state ignores it. No full app run (once, at the end of P4).

🤖 Generated with [Claude Code](https://claude.com/claude-code)
