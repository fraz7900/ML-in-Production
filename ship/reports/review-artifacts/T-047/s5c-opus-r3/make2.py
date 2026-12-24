"""Adds the corner cases, each with the new hold (700 ms) and the old one (100 ms), to the scratch test."""
from pathlib import Path

path = Path("src/review-offer.test.ts")
text = path.read_text()
for old, new in [
    ("    clean: () => ({}),\n",
     "    clean: () => ({}),\n"
     "    edgeNew: () => ({ approach: 645, stand: 540 }),\n"
     "    pausesNew: () => ({ approach: 600, stand: 450, after: 100, stand2: 450 }),\n"
     "    pausesOld: () => ({ approach: 600, stand: 450, after: 100, stand2: 450, hold: 100 }),\n"
     "    after1350Old: () => ({ after: 1_350, hold: 100 }),\n"),
    ("holdWait(holder, 700,", "holdWait(holder, R.hold ?? 700,"),
]:
    if text.count(old) != 1:
        raise SystemExit(f"{text.count(old)} matches for: {old}")
    text = text.replace(old, new)
path.write_text(text)
