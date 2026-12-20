"""Run from repository root. D-116 specifies the intended merge order."""
from pathlib import Path

doc = Path("projects/yaarian/docs/revision-design-addendum-watermark.md").read_text()
note = doc.split("- F-T-028-1502:", 1)[1].split("\n\n", 1)[0]
assert "T-028 backend lands before T-014 Contract A" in note
assert "ship in either order" not in note, note
