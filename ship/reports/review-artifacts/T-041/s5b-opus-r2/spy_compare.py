"""Planted faults that hit nothing or more than one place, and those whose place moved between two revisions."""
import json
import sys

D = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t041-s5b-opus-r2/out/"


def load(name):
    rows = {}
    for line in open(D + f"spy-{name}.jsonl"):
        r = json.loads(line)
        rows.setdefault((r["site"], r["test"], r["from"]), r)
    return rows


head, base = load("head"), load("pre5a")
print("replaces seen: head", len(head), "pre5a", len(base))
print("\nNO HIT or no change at head")
for k, r in head.items():
    if r["at"] == "NO HIT" or r["same"]:
        old = base.get(k)
        print("  ", r["site"], r["line"], "|", r["test"][-90:], "|", r["from"][:90], "| before S5a:", old and (old["at"], old["same"]))
print("\nmore than one hit at head")
seen = set()
for k, r in head.items():
    if r["hits"] > 1 and (r["site"], r["from"]) not in seen:
        seen.add((r["site"], r["from"]))
        old = base.get(k)
        print("  ", r["site"], r["line"], r["hits"], "| owner", r["owner"], "| before:", old and (old["hits"], old["owner"]), "|", r["from"][:80])
print("\nowner of the hit changed since before S5a")
for k, r in head.items():
    old = base.get(k)
    if old and old["owner"] != r["owner"]:
        print("  ", r["site"], r["line"], old["owner"], "->", r["owner"], "|", r["from"][:80])
print("\nonly at head:", [(k[0], k[2][:60]) for k in head if k not in base][:20])
print("only before S5a:", [(k[0], k[2][:60]) for k in base if k not in head][:20])
if "all" in sys.argv:
    for k, r in head.items():
        print(r["site"], r["line"], r["hits"], r["owner"], "|", r["from"][:70])
