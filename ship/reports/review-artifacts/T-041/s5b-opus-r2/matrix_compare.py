"""The decision table: this head against b224d07d (my run) and against S5a (the first review's saved table)."""
import collections
import json

ROOT = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/"
head = json.load(open(ROOT + "t041-s5b-opus-r2/out/matrix-head.json"))
prev = json.load(open(ROOT + "t041-s5b-opus-r2/out/matrix-prev.json"))
tables = {"prev": prev}
try:
    tables["S5a"] = json.load(open(ROOT + "t041-s5b-opus-r2/out/matrix-s5a.json"))
except OSError as error:
    print("no base table", error)

for name, old in tables.items():
    print(f"\n{name}: cells {len(old)} head {len(head)} same keys {old.keys() == head.keys()}")
    keys = [k for k in head if k in old]
    for field in ("status", "body", "headers", "log", "after", "waited", "probes"):
        differ = [k for k in keys if old[k][field] != head[k][field]]
        print("  ", field, "differs in", len(differ), differ[:3])
    words = collections.Counter((old[k]["body"].get("error"), head[k]["body"].get("error"), tuple(old[k]["log"]), tuple(head[k]["log"])) for k in keys if old[k]["body"] != head[k]["body"])
    for w, n in sorted(words.items(), key=str): print("     word", w, n)
    count = [k for k in keys if len(old[k]["statements"]) != len(head[k]["statements"])]
    print("   number of statements differs in", len(count), collections.Counter("/".join(k.split("/")[:3]) for k in count))
    grown = [k for k in keys if old[k]["status"] >= 400 and head[k]["status"] < 400]
    to503 = [k for k in keys if old[k]["status"] != 503 and head[k]["status"] == 503]
    print("   refusal became permission", grown, "| became 503", to503)
print("\nlog lines per request", collections.Counter(len(v["log"]) for v in head.values()))
