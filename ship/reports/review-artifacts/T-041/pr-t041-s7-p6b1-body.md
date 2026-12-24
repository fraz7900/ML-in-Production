## T-041 S7 P6b1: the cards hear a Block at the tap (F-T-041-2336)

`agent/T-041-s7-p6b1-block` @ `24e25e02`

**For users:** nothing yet. Block itself behaves and reads as before.

**Changes:** `CallController.subscribeBlocks` is told of each Block before the call is given up, with a promise of `stored`, `refused` (4xx) or `unknown` (no answer, 5xx). `blockPeer` still returns `ok` or `failed`, so no caller changes. New `blockWatch.ts`: a person's cards come back only when every Block of them was clearly refused and the server has said nothing of its own. The list for P6 in `answerMachine.ts` is corrected (points 5 and 12).

**Tests and faults:** block rows in `practiceAnswerJoin.test.ts`; 9 deliberate faults, all red.

**Limits:** the asker's side still hears a block from the server only, as before.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
