"""The guide's sentences about a turn of the loop. Every old text must stand in the README exactly once."""
from pathlib import Path

path = Path("README.md")
text = path.read_text()
for old, new in [
    ("a turn takes at most 500 of a kind and has ten seconds, so a big backlog takes several turns, one a minute;",
     "a turn takes up at most 500 pairs, requests or accounts of each kind, each pair with all its messages, consents "
     "and calls as far as the time goes; it works for about ten seconds and finishes the step it has begun; a turn "
     "starts each minute unless the one before is still running, so a big backlog can take several turns;"),
    ("can take the loop several turns, one a minute;", "can take the loop several turns;"),
    ("advances once a minute in all modes", "advances about once a minute in all modes"),
]:
    assert text.count(old) == 1, old
    text = text.replace(old, new)
path.write_text(text)
