"""Copy historical probe helpers and use the same test case and app for all three."""
from pathlib import Path
from subprocess import check_output

here=Path(__file__).resolve().parent
folder=Path("projects/yaarian/services/backend/src/safety/erase")
for commit,name in [("bcc3633a8","main"),("39a2ade2e","round1")]:
    text=check_output(["git","show",f"{commit}:{folder}/test-s7-world.ts"])
    (here/folder/f"{name}-world.ts").write_bytes(text)

