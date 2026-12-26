# python3 -I data/k3r2o/results.py c1b|g|e|b2 : writes the result file of one slice.
import json, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import importlib
B = "projects/yaarian/services/backend/"
def f(id, sev, status, file, line, title, evidence, test, cls="new"):
    return {"id": id, "severity": sev, "class": cls, "status": status, "file": B + file, "line": line, "title": title,
            "evidence": evidence, "test": test, "decision": None}
part = importlib.import_module("part_" + sys.argv[1])
name, summary, findings = part.build(f)
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", name)
json.dump({"summary": summary, "findings": findings}, open(out, "w"), indent=2, ensure_ascii=False)
print(name, len(findings))
