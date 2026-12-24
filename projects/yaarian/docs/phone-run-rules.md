# Judging a measured two-phone call (for the two readers)

Each reader works alone, from the run's record file; `npx tsx scripts/phone-call-test.ts --show <file>` prints its numbers. The program's result below the table is only a hint.

**For each rule and phone write PASS, FAIL or NOT KNOWN.** NOT KNOWN: not seen, missing, not understood, or a time that could fall on either side of a limit. **The run passes only if both readers pass every rule; NOT KNOWN or disagreement is not passed.**

Look at two rows first. "clock": if it jumped, the widest line time is over 1.5 s, or lines have no known time, a rule that hangs on such a time near a limit is NOT KNOWN. "reading": when the log was read, and why each stretch ended ("ended by us": Ctrl-C; "cable": the phone did not answer; "ended by itself"). Lines missing while it was read were not written by the app; missing outside those stretches they are NOT KNOWN. A reader can also stay on and go deaf, which looks like a silent app: where a phone's lines stop while its dumps show the call going on, that is NOT KNOWN too.

The long call is the first one connected, the call with Block the last.

| Rule | PASS means | Table row |
|---|---|---|
| 0 record | Each phone's lines come from one start of the app, at most 3 are lost in a call, and there are two calls, one after the other: the long one ended with End, then one with Block. | 0, 1 |
| 1 long call | Connected for 300 s (each phone at least 298 s, one at least 300 s), no lost connection. | 1 |
| 2 transport | Each direction: at least 48 of 60 readings known, every known one tcp port 17881. One other is FAIL. | 2 |
| 3 sound | Bytes grow both ways in every 15 s; an "I hear" tap in the first and in the last minute, with sound energy; energy still grows in the last minute; the app never says its microphone is off. | 3, energy, microphone |
| 4 during the call | Every dump from 3 s after "connected" to the End tap: recording, communication mode, speaker off, with no 5 s without a look. | 4 |
| 5 End | Recording just before the tap; both phones end within 5 s of it; microphone and call mode are off within 5 s and stay off for 10 s; one phone says "local", the other "remote"; the server ended the call. | 5, Server |
| 6 Block | The same for the second call with Block: it ended after the Block tap, and a block stands between the two accounts. | 6, Server |
| 7 after | The microphone is still off 10 s after each call. | 7 |

**Two things the hint cannot see**
1. "lost" just after the End or Block tap is ordinary only if the "last readings before the tap" still grew. If bytes and sound had stopped, the connection was dead earlier: the call was not good.
2. A microphone that went off in the last 2 or 3 s before End may go unseen: check "last dumps before" in row 5, and the dumps in the file.

**Also know**
- Android 10 and 11 do not report sound mode or speaker: the earpiece is NOT KNOWN there (rules 4 to 6).
- Dumps are samples. Mode and speaker are the whole phone's, not only this app's.
- No new call is tried after Block: the server refuses one while a block stands, so a standing block is enough (also where the hint says "refused").
- A line's time assumes the fastest line of each app start was stamped without delay (a few ms).
- What was "already at the first look" at the database may have been so long before.
- Which phone's dumps are whose cannot be checked from the file.
- "port mappings lost" or "dumps failed": a cable was out; say what of the call that covers.
- A phone clock set back while its log was not being read can lose lines; they show only as "lines lost".
- "with local changes" in the first line: what ran differs from that commit; say so with your result.
