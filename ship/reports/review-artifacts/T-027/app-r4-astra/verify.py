from pathlib import Path
import subprocess
import json
root=Path(__file__).resolve().parent
for name,head in [("first","59219163a"),("second","45facc108"),("before","1ca328f4e"),("firstold","ca78fb806")]:
    for file in ["src/SignedInApp.tsx","src/viewmodel/unfriend.ts","src/screens/ChatScreen.tsx","src/screens/ProfileScreen.tsx","__tests__/unfriend.test.ts"]:
        expected=subprocess.check_output(["git","show",head+":projects/yaarian/apps/mobile/"+file])
        assert (root/name/"apps/mobile"/file).read_bytes()==expected
for s in json.loads((root/"result.json").read_text())["slices"]:
    assert subprocess.check_output(["git","rev-parse",s["head"][:9]]).decode().strip()==s["head"]
    issues=[f["id"] for f in s["findings"] if f["status"]=="open" and f["severity"]!="MINOR" and f["class"] in ["new","regression"]]
    assert s["verdict"]==("FAIL" if issues else "PASS")
    print(s["slice"],s["verdict"],issues)
print("Scratch sources match after mutation tests.")
