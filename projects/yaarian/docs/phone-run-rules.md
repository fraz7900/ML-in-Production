# Judging a measured two-phone call (for the two readers)

Each reader works alone, from the run's record file. `npx tsx scripts/phone-call-test.ts --show <file>` prints its numbers. The program's result below the table is only a hint: decide from the numbers, and from the file where the table does not say enough.

**For each rule and each phone write PASS, FAIL or NOT KNOWN.** NOT KNOWN: the thing was not seen, a line or a dump is missing or not understood, or a time span could fall on either side of a limit. NOT KNOWN is not passed. **The run passes only if both readers pass every rule; where they disagree, it is not passed.**

First look at the "clock" row: if a phone's clock jumped, its widest line time is over 1.5 s, or lines have no known time, a rule that hangs on such a time near a limit is NOT KNOWN. Then at the "reading" row: it shows the stretches in which the log was read, and why each ended ("ended by us": Ctrl-C; "cable": the phone did not answer; "ended by itself": the reader stopped). Between stretches nobody looked, and what is missing is NOT KNOWN. No lines of the app while the log was read means the app wrote nothing, with one limit: a reader can stay on and go deaf, which looks the same. So where a phone's lines stop while its dumps show that the call goes on, what is missing is NOT KNOWN. The long call is the first one that was connected, the call with Block the last.

| Rule | PASS means | Table row |
|---|---|---|
| 0 record | Both phones' lines come from one start of the app, at most 3 lines are lost in a call, and there are two calls one after the other: the long one ended with End, then one ended with Block. | 0, 1 |
| 1 long call | Connected for 300 s (each phone at least 298 s, one at least 300 s), no lost connection. | 1 |
| 2 transport | Each direction: at least 48 of 60 readings known, every known one tcp port 17881. One other is FAIL. | 2 |
| 3 sound | Bytes grow both ways in every 15 s; an "I hear" tap in the first and in the last minute, with sound energy; energy still grows in the last minute; the app never says its microphone is off. | 3, energy, microphone |
| 4 during the call | Every dump from 3 s after "connected" to the End tap: recording, communication mode, speaker off, with no 5 s without a look. | 4 |
| 5 End | Recording just before the tap; both phones end within 5 s of it; microphone and call mode are off within 5 s and stay off for 10 s; one phone tapped and says "local", the other "remote"; the server ended the call. | 5, Server |
| 6 Block | The same for the second call with Block: it ended after the Block tap, and a block stands between the two accounts. | 6, Server |
| 7 after | The microphone is still off 10 s after each call. | 7 |

**Two things the hint cannot see. Look at them yourself.**
1. A phone says "lost" just after the End or Block tap (an ordinary end when the server closes the room): look at its "last readings before the tap". If bytes and sound had already stopped, the connection was dead earlier and the call was not good.
2. A microphone that went off in the last 2 or 3 s before End may go unseen: look at "last dumps before" in row 5, and at the dumps in the file.

**Also know**
- Android 10 and 11 do not say which sound mode or speaker they use: the earpiece cannot be judged on such a phone (NOT KNOWN in rules 4 to 6).
- The dumps are samples. They say what was so when the phone was looked at, not between.
- Mode and speaker are the whole phone's, not only this app's.
- No new call is tried after Block: the server refuses a new call while a block stands, so a standing block is enough (also where the hint says "refused").
- A line's time assumes that the fastest line of each start of the app was stamped without delay (in practice a few ms).
- What the database showed "already at the first look" may have been so long before it.
- Which phone's dumps are whose cannot be checked from the file.
- "port mappings lost" or "dumps failed" mean a cable was out: say what of the call it covers.
- A phone's clock that was set back while its log was not being read can lose the lines of that break. They show only as "lines lost".
- "with local changes" after the program's name (first line): what ran differs from that commit. Say so with your result.
