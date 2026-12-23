"""Write delayed variants of old and new tests (d-*.test.ts) into the copies that need them."""
from pathlib import Path

BASE = Path(__file__).resolve().parent
SRC = "services/backend/src"
HOLD = "await delay(3_400);"
LATE = "await delay(1_800); await delay(3_400);"  # the wait is noticed 1.8 s late
POST = "postSigned((listener.server.address() as AddressInfo).port, event)"
MIGRATE = "      await migrate(maintenancePool);\n"


def variant(copy: str, source: str, target: str, old: str, new: str, after: str = "") -> None:
    text = (BASE / copy / SRC / source).read_text()
    start = text.index(after) if after else 0
    if old not in text[start:]:
        raise SystemExit(f"{copy}/{source}: no match for {old!r}")
    (BASE / copy / SRC / target).write_text(text[:start] + text[start:].replace(old, new, 1))


for copy in ("head", "perwait"):
    variant(copy, "pr139-r2-repro.test.ts", "d-new-r2.test.ts", HOLD, LATE)
    variant(copy, "old-r2.test.ts", "d-old-r2.test.ts", HOLD, LATE)
    variant(copy, "pr139-r3-repro.test.ts", "d-new-r3.test.ts", HOLD, LATE)

LISTING = "timeout with an uncertain listing"
SLOW_POST = f"new Promise(r => setTimeout(r, 450)).then(() => {POST})"
variant("head", "join-removal.test.ts", "d-new-removal.test.ts", POST, SLOW_POST, LISTING)
variant("head", "old-join-removal.test.ts", "d-old-removal.test.ts", POST, SLOW_POST, LISTING)

# Slow migrations inside the child: they share Fastify's 10 s with the barrier's 5 s.
app = BASE / "slowmigrate" / SRC / "app.ts"
if app.exists():
    text = app.read_text()
    if "SLOW" not in text:
        app.write_text(text.replace(MIGRATE, MIGRATE + "      await new Promise(r => setTimeout(r, 5_500)); // SLOW\n", 1))
print("ok")
