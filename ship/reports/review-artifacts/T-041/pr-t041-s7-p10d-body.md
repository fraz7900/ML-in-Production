fix(mobile): a lost microphone question, cards a taken yes has closed, the sentence on the card (T-041 S7 P10d)

## What this brings for users

The practice screens stay switched off. When they are on:

- If the phone never answers the microphone question, later taps still work: after 60 seconds, or as soon as the app is at the front again, the next tap looks at the permission anew.
- After a yes that the server took but that led to no call, a request the server closed along with it is not shown as if it were still open. Each other card is read first.
- At the largest type, the title of the card stays on screen when the card says why it needs the microphone. The answers move down when that sentence comes, and do nothing for the first second after it. (In this slice "Report or block" is not held for that second; P13b holds it too.)

## Changes

- `practice/microphone.ts`: the question that is out is forgotten after its limit and when the app comes to the front. A caller that is waiting then gets 2 more seconds for the answer, and no after that.
- `practice/meeting.ts`: coming to the front tells the microphone first.
- `practice/answerMachine.ts`: after a yes to me that was accepted and brought no call here (also one taken by another phone of mine), the other known requests are read before one is drawn. After a call that connected, the next card is drawn at once, as before.
- `ui/PracticeCard.tsx`: the microphone sentence is in the part that scrolls.

## Tests

- F-T-041-2561 and 2575: the two failing cases are in the first commit; more cases for both were added.
- F-T-041-2562: the sentence is inside the scrolling part, once.
- F-T-041-2563: the five promises now have tests. F-T-041-2576: the list is read at the front also when the card up is past its length.
- Two existing tests changed:
  - `practiceMicrophone`: a case expected a lost question to stay the one that is out. The brief changes that behaviour, so it now expects the next tap to ask anew.
  - `practiceAnswerLeave`: its helper now also leaves out the read of the next card, as it already left out that card's timer. Seven cases compare the exact effects of leaving and would otherwise see the new read; the reads are asserted in `practiceOpenPoints`.

## Faults put in on purpose

24, one at a time, against the practice tests. 23 turn a test red. The one that does not (a second coming to the front no longer restarts the 2 seconds) changes nothing a person can see.

## Results

Typecheck and lint clean. Full app suite: 3080 passed, 10 to do, none failed. `scripts/check.sh` passes.

## The three seeds

- 500214: a lost last event (the asker cancelled and the word never arrived; the card was drawn within its length). Allowed. At this head the run takes another course and draws no dead card.
- 601231: a lost last event (the request expired and the word never arrived). Allowed; still reported.
- 700658: the family of 2575: a card was drawn again after a taken yes with no call. Repaired. So is seed 200119.

The random driver counts "two questions of the phone at once" as a fault, and never lets go of a question that is not answered. The repair for 2561 asks again on purpose, so for these runs that one check was turned into a note.

## Limits

- Not tried on a phone or an emulator.
- If the app is reported at the front while the phone's dialog is still up, a tap that is waiting gets no after 2 seconds; the next tap looks at the permission again.
- A read that fails follows the existing rules for card reads.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
