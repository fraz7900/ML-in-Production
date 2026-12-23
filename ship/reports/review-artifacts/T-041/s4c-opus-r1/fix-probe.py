"""Repairs my own probe 907 (one timestamp per statement) and makes the second mutant copy from m1."""
import shutil
from pathlib import Path

HERE = Path(__file__).resolve().parent
for path in (HERE / "extra-cases.ts.txt", HERE / "head/src/zz-r1.test.ts", HERE / "fix/src/zz-r1.test.ts"):
    text = path.read_text()
    start = text.index('it("907 probe')
    end = text.index("const explain", start)
    path.write_text(text[:start] + text[start:end].replace("clock_timestamp()", "now()") + text[end:])
if not (HERE / "m2").exists():
    shutil.copytree(HERE / "m1", HERE / "m2", symlinks=True)
print("ok")
