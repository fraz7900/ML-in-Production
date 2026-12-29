import re,pathlib
for file in sorted(pathlib.Path(__file__).parent.glob("*.log")):
 if file.stem in ("tracked","static","marks","base","check"):continue
 print(file.stem)
 for line in file.read_text().splitlines():
  if re.match(r" [✓×] ",line):
   print(line.split("|")[1],line[1],line.split(">")[-1].strip()[:38],line.split()[-1])
  elif re.match(r"(AssertionError:|Error:|TypeError:|vitest exit| FAIL |   Duration|     →)",line):
   if line.startswith(" FAIL "): print(line.split("|")[1] if "|" in line else line[:90],end=" ")
   else:print(re.sub(r"seed=.*?last=\[.*?\] ","",line)[:155])
