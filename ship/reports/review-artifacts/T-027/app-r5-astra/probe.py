"""Use the signed-in app harness for the original 434 timeline."""
from pathlib import Path
scratch = Path(__file__).resolve().parent
tests = scratch / "second/apps/mobile/__tests__"
harness = (tests/"extra4.test.ts").read_text().split('it.each(["old first"')[0]
(tests/"recovery.test.ts").write_text(harness + (scratch/"cases.ts").read_text())
