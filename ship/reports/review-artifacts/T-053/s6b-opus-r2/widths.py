"""Which code points does Unicode's table or the C library call wider than the function counts?"""
import ctypes
import json
import locale
import pathlib
import unicodedata

print("locale", locale.setlocale(locale.LC_ALL, "C.UTF-8"), "Unicode", unicodedata.unidata_version)
libc = ctypes.CDLL(None)
HERE = pathlib.Path(__file__).parent
counted = {k: v for part in range(8) for k, v in json.loads((HERE / f"counted-{part}.json").read_text()).items()}
counted = dict(sorted(counted.items(), key=lambda item: int(item[0])))


def ranges(points: list[int]) -> str:
    out: list[list[int]] = []
    for p in points:
        if out and p == out[-1][1] + 1:
            out[-1][1] = p
        else:
            out.append([p, p])
    return f"{len(points)}: " + ", ".join(f"{a:04X}-{b:04X}" for a, b in out[:60])


print("kept", len(counted), "counts", {n: list(counted.values()).count(n) for n in set(counted.values())})
wide, clib, unpiled = [], [], []
for key, seen in counted.items():
    cp = int(key)
    width = libc.wcwidth(cp)
    if unicodedata.east_asian_width(chr(cp)) in "WF" and seen < 2:
        wide.append(cp)
    if width > seen:
        clib.append(cp)
    piles = unicodedata.category(chr(cp)).startswith("M") or 0x1161 <= cp <= 0x11FF or 0xD7B0 <= cp <= 0xD7FB
    if width == 0 and not piles:
        unpiled.append(cp)
print("wide by Unicode, counted less", ranges(wide))
print("wider by wcwidth than counted", ranges(clib))
print("counted none", ranges([int(k) for k, v in counted.items() if v == 0]))
print("no column by wcwidth, does not pile", ranges(unpiled))
