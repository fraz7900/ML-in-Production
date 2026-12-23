"""Where do the author's friend-call recordings differ from the base, and is it only the order?"""
import json
from collections import Counter
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent


def leaves(node: object, path: tuple = ()) -> list[tuple[tuple, object]]:
    if isinstance(node, dict):
        return [item for key, value in node.items() for item in leaves(value, (*path, key))]
    if isinstance(node, list):
        return [item for index, value in enumerate(node) for item in leaves(value, (*path, index))]
    return [(path, node)]


base = dict(leaves(json.loads((DATA / "s4b-friend-compare/base-1.json").read_text())))
for name in ("after-fix2.json", "friend-old.json", "friend-new.json"):
    other = dict(leaves(json.loads((DATA / "s4c" / name).read_text())))
    paths = [path for path in {**base, **other} if base.get(path) != other.get(path)]
    print("\n", name, "leaves", len(base), len(other), "different", len(paths))
    print("  same values, other order:", Counter(map(repr, base.values())) == Counter(map(repr, other.values())))
    for path in paths[:8]:
        print("  ", path, "|", repr(base.get(path))[:110], "->", repr(other.get(path))[:110])
