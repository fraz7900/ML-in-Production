from pathlib import Path
import json, shutil, subprocess, tempfile
root = Path("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra")
app = root / "projects/yaarian/apps/mobile"
work = Path(tempfile.mkdtemp(prefix="s3b-review-",dir=root/"data"))
print(work,flush=True)
jest = root/"projects/yaarian/node_modules/.bin/jest"
for label in ["head","base"]:
    dest=work/label
    for d in ["src","test-support"]:
        shutil.copytree(app/d,dest/d)
    shutil.copyfile(app/"App.tsx",dest/"App.tsx")
    (dest/"__tests__").mkdir()
    shutil.copyfile(root/"data/t033-s3b-astra-r1.test.ts",dest/"__tests__/t033-s3b-astra-r1.test.ts")
    if label=="base":
        for f in ["src/session/authController.ts","src/api/client.ts","App.tsx","src/SignedInApp.tsx"]:
            (dest/f).write_bytes(subprocess.check_output(["git","show","825d2610:projects/yaarian/apps/mobile/"+f],cwd=root))
report=work/"report.json"
config=dict(rootDir=str(work),preset="jest-expo",cacheDirectory=str(work/"cache"),modulePaths=[str(app/"node_modules"),str(root/"projects/yaarian/node_modules")])
p=subprocess.run([str(jest),"--config",json.dumps(config),"--runInBand","--json","--outputFile",str(report)],cwd=app,capture_output=True,text=True,timeout=65)
if not report.exists():
    print(p.stderr[:1500])
    raise SystemExit(1)
r=json.loads(report.read_text())
for suite in sorted(r["testResults"],key=lambda s:s["name"]):
    name=str(Path(suite["name"]).relative_to(work))
    cases=suite["assertionResults"]
    bad=[c for c in cases if c["status"]=="failed"]
    print(name,len(cases),len(bad),"failed")
    if not cases: print(suite["message"][:600])
    for c in bad[:12]:
        print(" ",c["title"][:90])
        if name.startswith("head"):print(c["failureMessages"][0][:475])


