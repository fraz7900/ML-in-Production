"""Puts the S6b2b sentences into the README. Every old text must stand in it exactly once."""
import subprocess
from pathlib import Path

path = Path("README.md")
# From the committed guide, so that the script gives the same result however often it is run.
text = subprocess.run(["git", "show", "HEAD:projects/yaarian/services/backend/README.md"],
                      capture_output=True, text=True, check=True).stdout


def put(old: str, new: str) -> None:
    global text
    assert text.count(old) == 1, old
    text = text.replace(old, new)


put("4. Start the backend. The executable prints",
    "4. **First read \"A restore brings erased things back\" below.** Then start the backend. The executable prints")
start = text.index("If a backup is restored all the same, let no app reach the server")
last = "what had not yet been closed in the backup stays."
end = text.index(last, start) + len(last)
put(text[start:end],
    "If a backup is restored all the same, let no app reach the server until a person has settled what to do about what was lost (notes: `e6-restore-notes.md` of T-052). And do not go on to step 4 above yet: **the server stays stopped until a person has put back what was lost** (first of all: which reports have to be kept) **or has secured a copy of them.** A start deletes things in every mode (see \"What `off` does not stop\"), and a report that was marked as kept after the backup was made has lost that mark. If nobody can say what was lost, do not start from that backup. The staff command (below) can preserve a report while the server is stopped. Then, with the server still stopped:\n"
    "\n"
    "1. Run `ANALYZE` on the database.\n"
    "2. Run `erase check`. While the line has not moved since the backup it says `waiting_for_clock=true` if the backup is more than 24 hours old, `would_move_hours=` says how far `go-on` would move the line, and `due=` counts only what had ended before the line. Compare the clocks. `erase go-on` shows the move and `erase go-on --yes` makes it.\n"
    "3. Run `erase dry-run`. Before the move it says `status=erase_waits_for_clock reason=clock_ahead`, with the counts below `after_go_on:`.\n"
    "4. Only now go on to step 4 above, with `ERASING=off` or what it was. With `chats` or `all`, what was due is erased again; what had not yet been closed in the backup stays.\n"
    "\n"
    "These commands need no server that has run. They neither use nor apply `CONSENT_ERA`: that happens at the start. They run no migration, so on a backup from an older build they can answer `erase_failed`, and the staff command refuses an older database. Then only a start of this build's server brings the tables up to date, and it deletes as said, so start only once the copy is secured.\n"
    "\n"
    "Tried: `ANALYZE`, `check`, `dry-run`, `go-on`, `go-on --yes` and the staff command's preserve, on a filled database made to look restored (line 34 days old, old consent era, no server started since), with development settings; a database two migrations behind answered as usual, one six behind with `erase_failed`. Not tried: a restore from a real backup, staging or production settings, a large database, and the start after these commands.")
put("while erasing is off. What the running server erases:", "while erasing is off. What the erasing loop erases:")
put("- `off`: none of what follows. (The small clean of sign-in hashes and invitation codes, above, runs in every mode.)",
    "- `off`: none of what follows. The server's other clean-ups go on (see \"What `off` does not stop\").")
put("Set back to `chats`, ended chats go on being erased and nothing else is; set to `off`, nothing more is erased. Neither brings anything back.",
    "Set back to `chats`, the loop goes on erasing ended chats and nothing else; set to `off`, the loop erases nothing more. The other clean-ups go on either way. Neither brings anything back.")
put("After a restore or a big load, run `ANALYZE`",
    "**What `off` does not stop.** In every mode the running server deletes reports whose time is over and that are not marked as kept, practice requests that led to no call, 24 to 48 hours after they ended, invitation codes a day after their end, and its own finished work records; and it empties sign-in hashes after their time. A start with a higher `CONSENT_ERA` deletes every consent.\n\n"
    "After a restore or a big load, run `ANALYZE`")
path.write_text(text)
