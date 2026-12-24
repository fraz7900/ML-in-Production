"""The hand checks of known-gaps-for-judges.md, done by a program, to see that each finds its fault.

Usage: python3 hand_checks.py RECORD.json ...
"""
import json
import sys
from itertools import combinations
from pathlib import Path

DRIFT = 0.0005  # what a clock may drift, seconds per second
TCP = {"proto": "tcp", "port": 17881}


def clock_pairs(phone: dict) -> str:
    """Check 1: any two answers of the phone's clock must overlap."""
    samples = phone["clock"]["samples"]
    bad = [
        (a["at"], b["at"])
        for a, b in combinations(samples, 2)
        if max(a["phoneAhead"]["from"], b["phoneAhead"]["from"]) - min(a["phoneAhead"]["to"], b["phoneAhead"]["to"])
        > abs(a["at"] - b["at"]) * DRIFT + 0.0005
    ]
    widest = max((s["phoneAhead"]["to"] - s["phoneAhead"]["from"] for s in samples), default=None)
    return f"pairs that cannot be one clock: {len(bad)} {bad[:3]}; widest answer {widest:.3f}; drifted {phone['clock']['drifted']}"


def taps(record: dict) -> list[tuple[str, int, dict]]:
    return [
        (row["line"]["b"], p["phone"], row)
        for p in record["phones"]
        for row in p["lines"]
        if row["line"]["k"] == "tap" and row["line"]["b"] in ("end", "block")
    ]


def before_tap(phone: dict, button: str, tap: dict, call: int) -> list[str]:
    at = tap["at"]
    if at is None:
        return [f"{button}: tap without a time"]
    rows = [r for r in phone["lines"] if r["line"]["k"] == "reading" and r["line"]["c"] == call and r["at"]]
    sure = [r for r in rows if r["at"]["to"] < at["from"]]
    maybe = [r for r in rows if r["at"]["to"] >= at["from"] and r["at"]["from"] <= at["to"]]
    after = [r for r in rows if r["at"]["from"] > at["to"]]
    out = []
    last = sure[-2:]
    names = ("bytesUp", "bytesDown", "energy")
    if len(last) == 2:
        said = ", ".join(f"{k} {last[0]['line'][k]}->{last[1]['line'][k]}" for k in names)
        rose = all(None not in (last[0]["line"][k], last[1]["line"][k]) and last[1]["line"][k] > last[0]["line"][k] for k in names)
        out.append(f"last two before: {said}: {'rose' if rose else 'NOT ALL ROSE'}; age {at['to'] - last[1]['at']['from']:.2f}")
    others = [(r["at"], d, r["line"][d]) for r in sure[-3:] + maybe for d in ("up", "down") if r["line"][d] not in (TCP, None)]
    out.append(f"other transport near the tap: {others}")
    out.append(f"readings overlapping {len(maybe)}, after {len(after)}")
    dumps = [d for d in phone["dumps"] if d["to"] <= at["from"]]
    d = dumps[-1]
    out.append(f"last dump: {d.get('recording')} age {at['to'] - d['from']:.3f}: {'ok' if at['to'] - d['from'] <= 5 else 'OVER 5 s'}")
    return [f"{button}: {o}" for o in out]


def calls_of(phone: dict) -> list[int]:
    return list(dict.fromkeys(r["line"]["c"] for r in phone["lines"] if r["line"].get("p") == "connected"))


def other_facts(phone: dict) -> str:
    first = phone["dumps"][0]["from"]
    ns = [r["line"]["n"] for r in phone["lines"]]
    back = [n for a, n in zip(ns, ns[1:]) if n <= a]
    read = [r["lines"] for r in phone["log"]["readers"]]
    return f"first dump {first}; line numbers not rising: {back}; reader lines {read} for {len(ns)} rows"


def main() -> None:
    for name in sys.argv[1:]:
        record = json.loads(Path(name).read_text())
        print(f"== {Path(name).name}  disturbed={record.get('disturbed')}")
        for phone in record["phones"]:
            print(f" phone {phone['phone']}: {clock_pairs(phone)}")
            print(f"   {other_facts(phone)}")
            calls = calls_of(phone)
            for button, _who, tap in taps(record):
                if not calls:
                    continue
                for text in before_tap(phone, button, tap, calls[0] if button == "end" else calls[-1]):
                    print(f"   {text}")


if __name__ == "__main__":
    main()
