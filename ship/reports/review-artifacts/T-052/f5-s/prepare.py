from pathlib import Path
import subprocess as sp
p=Path("data/f5-s")
app=Path("projects/yaarian/apps/mobile")
for name in sp.check_output(["git","diff","--name-only","652270b8..HEAD","--",str(app/"src")],text=True).splitlines():
    target=p/"baseline"/Path(name).relative_to(app/"src")
    target.parent.mkdir(parents=True,exist_ok=True)
    target.write_bytes(sp.check_output(["git","show","652270b8:"+name]))
s=(app/"__tests__/f5App.test.ts").read_text()
s=s.split("// Astra q/empty")[0]+"async function phoneApp()"+s.split("async function phoneApp()")[1].split("// Astra o/lift")[0]
s=s.replace('from "../','from "../../projects/yaarian/apps/mobile/')
(p/"probe.test.ts").write_text(s+(p/"extra.ts").read_text())

