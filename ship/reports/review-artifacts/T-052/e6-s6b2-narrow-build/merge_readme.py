"""Resolves the one README conflict: the b side's two lines, with the a2 side's three changes put into the long one."""
from pathlib import Path

path = Path("README.md")
lines = path.read_text().split("\n")
start = lines.index("<<<<<<< HEAD")
middle = lines.index("=======", start)
end = lines.index(">>>>>>> agent/T-052-s6b2a-tools", middle)
(docker, ours), theirs = lines[start + 1:middle], lines[middle + 2]

added = "; nor does it count what becomes due later, or the sign-in hashes and invitation codes of the small clean"
after = "whether each can then go is not asked"
tail = ours[ours.index(" With `ERASING=all` the same holds"):]
assert theirs.count(after) == 1
merged = theirs.replace(after, after + added) + tail
lines[start:end + 1] = [docker, merged]
path.write_text("\n".join(lines))
