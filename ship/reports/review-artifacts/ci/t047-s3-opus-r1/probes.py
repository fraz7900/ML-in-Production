"""Second set of variants: a state that never comes, late looks, and a slow first read."""
from pathlib import Path

BASE = Path(__file__).resolve().parent
SRC = "services/backend/src"
POST = "postSigned((listener.server.address() as AddressInfo).port, event)"
LISTING = "timeout with an uncertain listing"
HOLD = "await delay(3_400);"


def edit(source: Path, target: Path, old: str, new: str, after: str = "") -> None:
    text = source.read_text()
    start = text.index(after) if after else 0
    if old not in text[start:]:
        raise SystemExit(f"{source}: no match for {old!r}")
    target.write_text(text[:start] + text[start:].replace(old, new, 1))


def src(copy: str, name: str) -> Path:
    return BASE / copy / SRC / name


# The server never answers and never reaches the lock.
for kind, name in (("new", "join-removal.test.ts"), ("old", "old-join-removal.test.ts")):
    edit(src("head", name), src("head", f"d-hang-{kind}.test.ts"), POST, "new Promise<Response>(() => undefined)", LISTING)

# The look at the lock is 300 ms late, with the per-wait fault in place.
edit(src("joinperwait", "join-removal.test.ts"), src("joinperwait", "d-late-look.test.ts"),
     "await Promise.all([release(a, 450)", "await new Promise(r => setTimeout(r, 300)); await Promise.all([release(a, 450)", LISTING)

# Round 3, 1141: the first wait is noticed 1.8 s late, with its old fault in place.
for kind, name in (("new", "pr139-r3-repro.test.ts"), ("old", "old-r3.test.ts")):
    edit(src("nostmt", name), src("nostmt", f"d-{kind}-r3.test.ts"), HOLD, "await delay(1_800); await delay(3_400);")

# Correct code, first read 400 ms late (the author's own delay for r2 1161).
era = src("slowread", "consent/era.ts")
if "SLOW" not in era.read_text():
    edit(era, era, "    const stored = await readStoredEra(",
         "    await new Promise(r => setTimeout(r, 400)); // SLOW\n    const stored = await readStoredEra(")
print("ok")
