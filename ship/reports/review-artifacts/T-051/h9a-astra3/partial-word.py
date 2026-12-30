"""README line 199 lists one word or silence. Run from data/h9a-astra3."""
from pathlib import Path
import subprocess
with open("short-word.err","wb") as err:
    p=subprocess.run(["prlimit","--fsize=4","timeout","-k","2","12","node","--env-file=../../../../data/h9a-astra3/local.env","dist/staff/waiting.js","arg"],cwd="../../projects/yaarian/services/backend",stdout=subprocess.PIPE,stderr=err)
data=Path("short-word.err").read_bytes()
print(p.returncode,p.stdout,data)
assert p.returncode==2 and not p.stdout
assert data in (b"usage\n",b""), "partial word also possible"

