"""Compare the columns the function counts with Unicode's East Asian Width and the C library's wcwidth."""
import ctypes
import json
import locale
import pathlib
import unicodedata

locale.setlocale(locale.LC_ALL, "C.UTF-8")
libc = ctypes.CDLL(None)
counted = json.loads((pathlib.Path(__file__).parent / "counted.json").read_text())


def ranges(points: list[int]) -> str:
    out: list[list[int]] = []
    for p in points:
        if out and p == out[-1][1] + 1:
            out[-1][1] = p
        else:
            out.append([p, p])
    return ", ".join(f"{a:04X}-{b:04X}" for a, b in out)


low_eaw, low_libc, zero = [], [], []
for key, seen in counted.items():
    cp = int(key)
    wide = unicodedata.east_asian_width(chr(cp)) in "WF"
    width = libc.wcwidth(cp)
    if wide and seen < 2:
        low_eaw.append(cp)
    if width == 2 and seen < 2:
        low_libc.append(cp)
    if width == 0 and seen > 0:
        zero.append(cp)
print("Unicode", unicodedata.unidata_version)
print("wide by Unicode, counted as one:", len(low_eaw), ranges(low_eaw))
print("wide by wcwidth, counted as one:", len(low_libc), ranges(low_libc))
print("no column by wcwidth, kept and not a combining sign:", ranges(zero))
