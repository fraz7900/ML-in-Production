"""Show that the no-clear case catches forgetting an overlapping later failure."""
from pathlib import Path
mobile = Path("projects/yaarian/apps/mobile")
tests = mobile / "__tests__"
source = (mobile / "src/screens/ChatScreen.tsx").read_text()
needle = "Math.max(current?.send ?? 0, number)"
assert source.count(needle) == 1
with (tests / "zz-older-max.tsx").open("x") as target:
    target.write(source.replace(needle, "number").replace('from "../', 'from "../src/').replace('from "./', 'from "../src/screens/'))
with (tests / "zz-older-max.test.ts").open("x") as target:
    target.write((tests / "zz-older-red576.test.ts").read_text().replace("fault576", "max"))
