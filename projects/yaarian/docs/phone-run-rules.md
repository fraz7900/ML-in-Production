# Judging a measured two-phone call (for the two readers)

**Lines that begin with "!!" say what to look at: a good run has none, except on Android 10 and 11.** Those under the first line, with a rule's number, are what the program's hint does not pass; those further down it cannot see. If lines of a call have no time, no other rule has a "!!" line: then read the rows. First look at those lines and at the line "looked until" of each phone: a good value that was last seen long before the tap says nothing about the end. A "!!" line is not FAIL by itself, but no rule it touches is passed until you can say why.

**A run whose first line says DOES NOT COUNT is repeated; do not judge it.** Not noticed: a phone's clock that is set and set back between two answers, or set after the last answer that the phone gave (its cable was out).

Each reader works alone; `npx tsx scripts/phone-call-test.ts --show <file>` prints a record's numbers. The result below the table is only a hint.

**For each rule and phone write PASS, FAIL or NOT KNOWN.** NOT KNOWN: not seen, missing, not understood, or a time that could fall on either side of a limit. **The run passes only if both readers pass every rule; NOT KNOWN or disagreement is not passed.**

Then two rows. "clock": if the widest line time is over 1.5 s, or lines have no known time, a rule that hangs on such a time near a limit is NOT KNOWN. "reading": when the log was read. A missing line number ("lines lost") was written by the app and did not reach the record. A silence with no number missing: while the log was read the app wrote nothing, outside those stretches it is NOT KNOWN. Where a phone's lines stop while its dumps show the call going on, the reader may have gone deaf: NOT KNOWN too.

The long call is the first one connected, the call with Block the last.

| Rule | PASS means | Table row |
|---|---|---|
| 0 record | Each phone's lines come from one start of the app, at most 3 are lost in each call, and there are two calls, one after the other: the long one ended with End, then one with Block. | 0, 1 |
| 1 long call | From "connected" to the first End tap (not to "ended"): each phone at least 298 s, one at least 300 s; no lost connection. | 1, Both phones |
| 2 transport | Each direction: at least 48 readings known (also if the call was longer than 60), every known one tcp port 17881. One other is FAIL. | 2 |
| 3 sound | Bytes grow both ways in every 15 s (up to 15.5 s passes); an "I hear" tap in the first and in the last minute, with sound energy; energy rose in the last 60 s; the app never says its microphone is off, in either call. Where a count fell, that stretch is NOT KNOWN. | 3, energy, microphone |
| 4 during the call | Every dump from 3 s after "connected" to the End tap: recording, communication mode, speaker off, with no 5 s without a look. | 4 |
| 5 End | A dump at most 5 s before the tap shows recording; both phones end within 5 s of it; microphone and call mode are off within 5 s and stay off for 10 s, with no 4 s without a look; one phone says "local", the other "remote"; the server ended the call. | 5, Server |
| 6 Block | The same for the second call with Block: it ended after the Block tap, and a block stands between the two accounts. | 6, Server |
| 7 after | The microphone is on only from the "connecting" line of a call to 5 s after its "ended": at every other look it is off, also while a call rings or after a ring that nobody answered (at least 10 s seen after each of the two calls). | 7, outside calls |

**Two things the hint cannot see**
1. "lost" just after the End or Block tap is ordinary only if the last reading is at most 7 s old at the tap and the "last readings before the tap" still rose. If bytes and sound had stopped, the connection was dead earlier: the call was not good. A connection that died in the last 7 s before the tap cannot be seen (up to 15 s where the call ended as "local" or "remote"). The sound energy also stands while the other side is silent: only a stand at the end of the talking gets a "!!" line; one in the middle is not marked.
2. A microphone that went off in the last 2 or 3 s before End may go unseen: check "last dumps before" in row 5, and the dumps in the file.

**Also know**
- Android 10 and 11 do not report sound mode or speaker: the earpiece is NOT KNOWN there (rules 4 to 6); rule 7 goes by the microphone alone.
- "drifted: YES" alone decides nothing. "still reading", "not finished" or "stopped by a fault": the record was not ended by Ctrl-C; what came after its last write is NOT KNOWN.
- Dumps are samples; mode and speaker are the whole phone's.
- No new call is tried after Block: a standing block is enough (also where the hint says "refused").
- "port mappings lost" or "dumps failed": a cable was out; say what of the call that covers.
- "with local changes" in the first line: what ran differs from that commit; say so with your result.
