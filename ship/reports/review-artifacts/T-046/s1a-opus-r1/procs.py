"""Read only. Processes whose /proc folder shows another owner than their real uid, or that cannot be read.
Prints the program name only: no arguments, no environment, no paths."""

import os
from collections import Counter

ME = os.getuid()
seen = Counter()
for pid in filter(str.isdigit, os.listdir("/proc")):
    try:
        shown = os.stat(f"/proc/{pid}").st_uid
        with open(f"/proc/{pid}/status") as handle:
            status = dict(line.rstrip("\n").split(":\t", 1) for line in handle if ":\t" in line)
        real = int(status["Uid"].split()[0])
    except (FileNotFoundError, ProcessLookupError, KeyError):
        continue
    if real != ME:
        continue
    try:
        os.readlink(f"/proc/{pid}/cwd")
        os.listdir(f"/proc/{pid}/fd")
        readable = "readable"
    except PermissionError:
        readable = "NOT readable"
    except FileNotFoundError:
        continue
    seen[(status["Name"], f"folder owner {shown}", readable)] += 1
for key, count in sorted(seen.items()):
    print(count, *key)
