"""Resolves the README conflict: the b side's lines, with the new turn sentences put in; then point 5 (step 3)."""
from pathlib import Path

path = Path("README.md")
lines = path.read_text().split("\n")
while "<<<<<<< HEAD" in lines:
    start = lines.index("<<<<<<< HEAD")
    middle = lines.index("=======", start)
    end = lines.index(">>>>>>> agent/T-052-s6b2a-tools", middle)
    lines[start:end + 1] = lines[start + 1:middle]
text = "\n".join(lines)


def put(old: str, new: str, maybe_done: bool = False) -> None:
    global text
    if maybe_done and old not in text and text.count(new) == 1:
        return
    assert text.count(old) == 1, old
    text = text.replace(old, new)


put("a turn takes at most 500 of a kind and has ten seconds, so a big backlog takes several turns, one a minute;",
    "a turn takes up at most 500 pairs, requests or accounts of each kind, each pair with all its messages, consents "
    "and calls as far as the time goes; it works for about ten seconds and finishes the step it has begun; a turn "
    "starts each minute unless the one before is still running, so a big backlog can take several turns;", True)
put("can take the loop several turns, one a minute;", "can take the loop several turns;", True)
put("advances once a minute in all modes", "advances about once a minute in all modes", True)
put("3. Run `erase dry-run`. Before the move it says `status=erase_waits_for_clock reason=clock_ahead`, with the counts "
    "below `after_go_on:`.",
    "3. Run `erase dry-run`. If step 2 said `waiting_for_clock=true` and the line has not been moved, it says "
    "`status=erase_waits_for_clock reason=clock_ahead`, with the counts below `after_go_on:`; otherwise, as with a "
    "younger backup, it gives the ordinary counts.")
path.write_text(text)
