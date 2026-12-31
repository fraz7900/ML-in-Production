"""Why is seed 3 of s7-model.test.ts red (401 instead of 204 in the last probe)? Three files in the copy of plant_order.py.

Run from the worktree root after plant_order.py; then run the three files with S7_SEED=3 -t "seed 3".

s7-base3   model and helper of the base, nothing planted    -> red in the same way: older than this slice
s7-who3    head; asks before the last probe whether G lives -> red with "G is deleted": the cause
s7-keepg   head; the random part never deletes G            -> green: the proposed fix
"""
from pathlib import Path
from subprocess import run

BASE = "fc7f8f26a27c23915630532efff8aa3bfe0283a5"
APP = "projects/yaarian"
FOLDER = "services/backend/src/safety/erase"
erase = Path(__file__).resolve().parent / "order" / APP / FOLDER


def at_base(name: str) -> str:
    return run(["git", "show", f"{BASE}:{APP}/{FOLDER}/{name}"], check=True, capture_output=True, text=True).stdout


def swap(text: str, before: str, after: str) -> str:
    assert text.count(before) == 1, before
    return text.replace(before, after)


model = (erase / "s7-model.test.ts").read_text()
LAST = "      await w.probe(G, HH, gh);\n      const due ="
ASK = "      expect(m.deleted.has(G.accountId), `${say()} G is deleted`).toBe(false);\n"
KEPT = "[I, J, C, F].includes(who)"

(erase / "test-s7-world-base3.ts").write_text(at_base("test-s7-world.ts"))
(erase / "s7-base3.test.ts").write_text(
    swap(at_base("s7-model.test.ts"), "./test-s7-world.js", "./test-s7-world-base3.js"))
(erase / "s7-who3.test.ts").write_text(swap(model, LAST, ASK + LAST))
(erase / "s7-keepg.test.ts").write_text(swap(model, KEPT, "[I, J, C, F, G].includes(who)"))
print("written: s7-base3, s7-who3, s7-keepg")
