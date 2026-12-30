from pathlib import Path
import subprocess
import difflib
from collections import Counter

root = Path("projects/yaarian/scripts")
old = subprocess.check_output(["git","show","6ed81b5de:projects/yaarian/scripts/try-server-set.ts"],text=True)
shared = (root/"server-set.ts").read_text().replace("export ","")
new = (root/"try-server-set.ts").read_text()
old_lines = Counter(old.strip().splitlines())
new_lines = Counter((shared + new).strip().splitlines())
print("Removed",list((old_lines-new_lines).elements()))
print("Added",list((new_lines-old_lines).elements()))
print("Ordered unchanged chunks in new files (old start, length)")
for file in (shared,new):
    print([(a+1,size) for a,b,size in difflib.SequenceMatcher(None,old.splitlines(),file.splitlines(),autojunk=False).get_matching_blocks() if size>1])
