test(mobile): promises of the asked side that no test held (T-041 S7 P13c)

## What this brings for users

Nothing changes in the app. These tests keep what users already get: a card that comes back waits behind the one that is up; the switch moves and frees itself when a change fails; the covered waiting screen is out of a screen reader's reach on both platforms; no card is drawn on an old word after a yes that led to no call.

## Changes

One new test file, `__tests__/practiceHeldPoints.test.ts`. On top of P13b.

## Faults put in on purpose

11, one at a time: the ones named for these points and two for the reads after a yes. Each turns a test red.

## Results

Typecheck and lint clean. Full app suite: 3125 passed, 10 to do, none failed. `scripts/check.sh` passes.

## Limits

Not tried on a phone or an emulator.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
