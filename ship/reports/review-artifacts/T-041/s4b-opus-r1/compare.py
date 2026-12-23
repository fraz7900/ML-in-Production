"""Compare the friend recordings of base and head case by case, and narrow the candidate fix to practice calls."""
import json
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
base, head = (json.loads((HERE / f"friend-{name}.json").read_text()) for name in ("base", "head"))
print("cases", len(base), len(head), "same names", list(base) == list(head))
different = [name for name in base if base[name] != head.get(name)]
print("different", len(different))
for name in different[:12]:
    keys = [key for key in base[name] if base[name][key] != head[name].get(key)]
    print(" ", name, keys)
    for key in keys:
        if key == "sql":
            pairs = [(a, b) for a, b in zip(base[name]["sql"], head[name]["sql"]) if a != b][:2]
            print("    lengths", len(base[name]["sql"]), len(head[name]["sql"]), pairs)
        else:
            print("   ", key, base[name][key], head[name][key])
print(Counter((r.get("status", r.get("outcome")), json.dumps(r.get("body")) if r.get("status") != 200 else "ok",
               (r["line"][0].get("error") if r.get("line") else None)) for r in head.values()))

fix = HERE / "fix/src/rooms/mint-precheck.ts"
fix.write_text(fix.read_text().replace('if (call.kind !== "friend" && call.state', 'if (call.kind === "practice" && call.state'))
