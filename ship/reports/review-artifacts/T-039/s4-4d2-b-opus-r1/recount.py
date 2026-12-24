"""Counts the numbers of a record again from the JSON alone, with nothing of the program."""
import json
import sys

rec = json.load(open(sys.argv[1]))
END, BLOCK = "end", "block"


def pick(lines, **want):
    return [x for x in lines if all(x["line"].get(k) == v for k, v in want.items())]


taps = {}
for button, call in ((END, 1), (BLOCK, 2)):
    taps[button] = [t["at"] for p in rec["phones"] for t in pick(p["lines"], k="tap", b=button, c=call)][0]


def hole(dumps, lo, hi):
    """Longest time without a look: from the start of one dump to the end of the next."""
    edges = [(lo, lo)] + [(d["from"], d["to"]) for d in dumps] + [(hi, hi)]
    return max(min(b[1], hi) - max(a[0], lo) for a, b in zip(edges, edges[1:]))


for p in rec["phones"]:
    ls = p["lines"]
    looked = [d for d in p["dumps"] if "failed" not in d]
    con = pick(ls, k="phase", p="connected", c=1)[0]
    end = pick(ls, k="phase", p="ended", c=1)[0]
    tap = taps[END]
    own = pick(ls, k="tap", b=END, c=1)
    stop = own[0]["line"]["t"] if own else end["line"]["t"]
    rs = [r["line"] for r in pick(ls, k="reading", c=1) if r["line"]["t"] <= stop]
    t0 = con["line"]["t"]
    still = max(b["t"] - a["t"] for a, b in zip(rs, rs[1:])) if rs else None
    to_end = (stop - (rs[-1]["t"] if rs else t0)) / 1000
    dur = [d for d in looked if d["from"] >= con["at"]["to"] + 3 and d["to"] <= min(tap["from"], end["at"]["from"])]
    aft = [d for d in looked if d["from"] >= tap["to"] and d["from"] < tap["from"] + 10]
    off = next((d for d in aft if d["recording"] == "no" and d["mode"] == "normal"), None)
    print("phone", p["phone"],
          "| ended-connected", (end["line"]["t"] - t0) / 1000,
          "| readings", len(rs), "tcp", sum(r["up"] == {"proto": "tcp", "port": 17881} for r in rs),
          "| widest between", max(still / 1000, (rs[0]["t"] - t0) / 1000), "| last reading to stop", to_end,
          "| dumps", len(dur), "hole", round(hole(dur, con["at"]["to"] + 3, min(tap["from"], end["at"]["from"])), 3),
          "| first off", round(off["to"] - tap["from"], 3) if off else None,
          "| after", len(aft), "hole", round(hole(aft, tap["to"], tap["from"] + 10), 3),
          "| on again after off", sum(1 for d in aft if off and d["from"] > off["from"] and d["recording"] == "yes"),
          "| rule 7", [len([d for d in looked if d["from"] >= e["at"]["to"] + 10 and d["from"] < e["at"]["from"] + 15])
                       for e in pick(ls, k="phase", p="ended")])
