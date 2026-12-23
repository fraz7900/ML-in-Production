## T-039 S4.4d2-a1: what the record of a measured call holds (D-450)

Branch `agent/T-039-s4-4d2-a1-record` on `e3c4583f` plus a merge of the readers and the hint `f9a589c3`. Commit `3872d542`, 376 changed lines. Pure: it starts no program and opens no connection. Nothing uses it yet; a2 and a3 do.

- `phone-record-time.ts`: each `date` answer of a phone gives an interval for "phone minus computer". A line's span on the computer's clock comes from the answers around it, and its early end widens by how late the log stamped it (stamp minus `t`, against the fastest line of the same app start). After a jump of the phone's clock all answers count.
- `phone-record.ts`: of a log only valid harness lines of our app's user id, each once; invalid ones are counted. Of a dump only recording, mode and speaker-off; failed dumps in a row are one entry. Of the database the state and times of each call and whether a block stands, with the window in which it changed. The file: seconds since the start, no serial or id, owner only, whole at every moment.

**Left out on purpose** (two readers do not need it): the raw log stamp and lateness per line (the span holds both), a count of wide spans (`widestLine` says it), a list of log-stream ends (a lost line is a gap in `n`, a cable a gap in the dumps), a count of failed database reads (the window of a change grows).

**Limits.** A forward jump of a phone's clock looks like lateness too, so spans around it are wide, never wrong. A jump and back between two `date` answers shows only in `widestLine`. Swapped dumps of the two phones cannot be seen in the data.

**Checks** on this commit: type check of the scripts, lint, 284 script tests: pass.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
