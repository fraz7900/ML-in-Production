"""Compare the matrix of base and head: decisions, visible replies, log codes, statements and waits."""
import collections
import json

D = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t041-s5b-opus-r1b/"
base, head = (json.load(open(D + f"matrix-{v}.json")) for v in ("base", "head"))
print("cells", len(base), len(head), "same keys", base.keys() == head.keys())

print("\n1. status or stored state differs between base and head")
for k in head:
    b, h = base[k], head[k]
    if (b["status"], b["after"]) != (h["status"], h["after"]):
        print("  ", k, b["status"], b["body"], b["after"], "->", h["status"], h["body"], h["after"])

print("\n2. changed words (base -> head, head log): count, example")
words = collections.defaultdict(list)
for k in head:
    b, h = base[k], head[k]
    if b["body"] != h["body"]:
        words[(b["body"].get("error"), h["body"].get("error"), tuple(b["log"]), tuple(h["log"]))].append(k)
for w, ks in sorted(words.items(), key=str):
    print("  ", w, len(ks), ks[0])

print("\n3. log code changed")
logs = collections.defaultdict(list)
for k in head:
    if base[k]["log"] != head[k]["log"]:
        logs[(tuple(base[k]["log"]), tuple(head[k]["log"]))].append(k)
for w, ks in sorted(logs.items(), key=str):
    moments = sorted({"/".join(k.split("/")[:4]) for k in ks})
    print("  ", w, len(ks), moments[:14])

print("\n4. head, per what/kind/moment/asker/hold: groups of causes that look alike")
groups = collections.defaultdict(lambda: collections.defaultdict(list))
for k, h in head.items():
    what, kind, moment, cause, asker, hold = k.split("/")
    seen = json.dumps([h["status"], h["body"], h["headers"], h["waited"], h["probes"], len(h["statements"]), h["after"]])
    groups[(what, kind, moment, asker, hold)][seen].append(cause)
for g, looks in groups.items():
    if len(looks) > 1:
        print("  ", "/".join(g))
        for seen, cs in looks.items():
            s = json.loads(seen)
            print("      ", s[0], s[1], "waited" if s[3] else "", f"probes {s[4]}", f"statements {s[5]}", s[6], cs)
    else:
        s = json.loads(next(iter(looks)))
        print("  ", "/".join(g), "ALL ALIKE", s[0], s[1], f"statements {s[5]}", s[6])
print("\n5. log keys", {tuple(h["logKeys"]) for h in head.values()}, "lines per request", {len(h["log"]) for h in head.values()})
