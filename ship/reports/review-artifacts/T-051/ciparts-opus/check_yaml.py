"""Read-only facts about the reviewed workflow: is step.sh the real step, are the gate's needs complete, are actions pinned."""
import pathlib
import re

import yaml

here = pathlib.Path(__file__).parent
root = here.parent.parent
text = (root / ".github/workflows/yaarian.yml").read_text()
flow = yaml.safe_load(text)
jobs = flow["jobs"]
step = next(s for s in jobs["static"]["steps"] if s.get("name") == "Every workspace with tests is run")
print("step.sh is the step of the file:", step["run"] == (here / "step.sh").read_text())
print("needs complete:", set(jobs["yaarian"]["needs"]) == set(jobs) - {"yaarian"})
print("top permissions:", flow["permissions"], "job permissions:", [n for n, j in jobs.items() if "permissions" in j])
print("continue-on-error anywhere:", "continue-on-error" in text)
print("actions all pinned:", all(re.search(r"@[0-9a-f]{40}$", s["uses"]) for j in jobs.values() for s in j["steps"] if "uses" in s))
print("expressions:", sorted(set(re.findall(r"\$\{\{.*?\}\}", text))))
for name, job in jobs.items():
    for s in job["steps"]:
        if "checkout" in s.get("uses", ""):
            print(name, "persist-credentials:", s["with"]["persist-credentials"])
        if "npm ci" in s.get("run", ""):
            print(name, s["run"])
