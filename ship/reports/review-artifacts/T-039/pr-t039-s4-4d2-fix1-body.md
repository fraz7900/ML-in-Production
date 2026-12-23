## T-039 S4.4d2, fix pass 1 of the recorder (a1 to a3)

One commit on `58ab1a6b`, for the two reviews of the recorder (F-T-039-1581 to 1588, 1621 to 1626). `scripts/**` only; no package. 373 lines added, 90 removed.

The main fault both reviews found: the record did not say when we were really looking.

| Finding | What changed | Test that shows it |
|---|---|---|
| 1582, 1621 | `log.read` is gone. Each phone has `log.readers`: from, to, how many log lines, why it ended (`cable`, `ended by itself`, `ended by us`, `still reading`). A reader is only started when the phone answers. The person is told when a reader ends, when its log is read again, and when no line of the app has come 20 s after it was opened. | recorder: "tells the person at once when a reader keeps ending", cable test; record: "says what was not seen" |
| 1581 | A line has a time only if a clock answer stands before and after it and the two fit; otherwise `at` is null. A line that stands lower than others of its app start may reach later, never past its arrival at the computer. One more clock answer after Ctrl-C. Each line keeps `stamp` and `arrived`. | record: "is never narrow and wrong, whatever the phone's clock did"; recorder: "gives the last lines a time" |
| 1583 | The first database look is marked `asFound`. | record: "keeps a change of the server's state" |
| 1584 | `createdWall`, `acceptedWall`, named in `times`; `lasted` gives both clocks of the computer at the end. | same, and "counts seconds from its start" |
| 1585 | `jumped` and `drifted` are two words; `untrustedFrom` says since when. | record: "gives a time only to a line with an answer on both sides" |
| 1586 | The comment names what is assumed. | none |
| 1588 | `stamp` is kept with each line. | "counts seconds from its start" |
| 1622 | The port look runs by itself; neither the clock nor the last write waits for it. Every look of the recording has the 5 s limit (never longer than the general one). | recorder: "waits neither for a look at the ports that hangs"; io: "gives every look of the recording five seconds" |
| 1623 | Closing the database is limited to 2 s; the adapter cuts the connection after 1.5 s. | recorder: same test as 1622. The cut in the adapter is not tested (it needs a server that goes silent). |
| 1624 | Tests for the exact `logcat` and `pm` arguments, `--user current`, a fault recorded as a fault, SIGKILL, read only, the clock look's limit, what step 7 is given, and that the command's own step 7 writes a record. | **Not tested: m05 and m06 (the database closed at the end and after an error), m12 (SIGTERM, hidden by the SIGKILL).** |
| 1625 | The note says that the run is recording; `--stop` then says that an `adb logcat` may still run and that unplugging ends it, and no longer says that everything is stopped. | recovery: "1625: after a run that was recording" |
| 1626 | The record's commit says "with local changes". | io: "says in the record that the files differ from the commit" |
| 1587 | No change: the ruling is that a standing block is enough; the readers' sheet (b2) says it. | none |

What still cannot be noticed:
- A phone's clock set away and back between two answers while every line of an app start lies in between.
- A log reader that stays running but goes deaf after its first lines looks like an app that writes nothing.
- No command here has run against a real phone.

Checks: 304 of 304 script tests, type check and lint clean, jest phone files 26 of 26, `bash scripts/check.sh` 83 passed and 1 skipped.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
