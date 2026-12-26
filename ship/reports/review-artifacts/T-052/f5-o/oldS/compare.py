from pathlib import Path
import json,subprocess as sp
here=Path("data/a7u-S")
app=Path("projects/yaarian/apps/mobile/src")
base=[]
for f in sp.check_output(["git","diff","--name-only","d39141f3..HEAD","--",str(app)],text=True).splitlines():
 base.append({"file":str(Path(f).relative_to(app)),"from":Path(f).read_text(),"to":sp.check_output(["git","show","d39141f3:"+f],text=True)})
(here/"before.js").write_text("module.exports={base:"+json.dumps(base)+"}")
(here/"baseTransform.js").write_text((here/"faulty.js").read_text().replace("./faults.js","./before.js"))
(here/"base.config.js").write_text((here/"jest.config.js").read_text().replace("faulty.js","baseTransform.js"))
