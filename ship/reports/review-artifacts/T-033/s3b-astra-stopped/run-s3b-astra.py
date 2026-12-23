from pathlib import Path
import json, shutil, subprocess, tempfile
root = Path("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra")
app = root / "projects/yaarian/apps/mobile"
work = Path(tempfile.mkdtemp(prefix="s3b-review-",dir=root/"data"))
print(work,flush=True)
jest = root/"projects/yaarian/node_modules/.bin/jest"
tests = ['pr200-approot','pr200-r3-d294','pr200-r4-gaps','pr200-r4-probe','pr200-r5-signout-call','sessionRenewCheck','sessionRenewCooldown','sessionRenewOnline','sessionRenewRetry','sessionRenewSignOut','t033-s3b-opus-r1']
controller = "src/session/authController.ts"
def copy(label, names, mutation=None):
    dest=work/label
    for d in ["src","test-support"]:
        shutil.copytree(app/d,dest/d)
    shutil.copyfile(app/"App.tsx",dest/"App.tsx")
    (dest/"__tests__").mkdir()
    for name in names:
        f=name+".test.ts"
        shutil.copyfile(app/"__tests__"/f,dest/"__tests__"/f)
    if label in ["head","base"]:
        shutil.copyfile(root/"data/s3b-astra.test.ts",dest/"__tests__/s3b-astra.test.ts")
    if label=="base":
        for f in [controller,"src/api/client.ts","App.tsx","src/SignedInApp.tsx"]:
            (dest/f).write_bytes(subprocess.check_output(["git","show","825d2610:projects/yaarian/apps/mobile/"+f],cwd=root))
    if mutation:
        f,old,new=mutation
        p=dest/f
        original=p.read_text()
        assert original.count(old)==1,old
        p.write_text(original.replace(old,new))
copy("head",tests)
copy("base",[])
copy("noCheck",["sessionRenewCheck","sessionRenewOnline","pr200-approot"],(controller,"this.checkAgainLater();",""))
copy("noSocket",["sessionRenewOnline"],("src/SignedInApp.tsx",'if (status === "open") onOnlineRef.current?.();',""))
copy("noElapsed",["pr200-r3-d294","sessionRenewCooldown"],(controller,"elapsedMs - last.elapsedMs < last.waitMs && ",""))
copy("noDate",["pr200-r3-d294","sessionRenewCooldown"],(controller," && nowMs - dateMs < last.waitMs",""))
copy("noError",["t033-s3b-opus-r1","sessionRenewOnline"],(controller,'if (this.sessionEpoch === epoch) this.update({ state: { kind: "storageError" } });',''))
copy("noForeground",["pr200-approot"],("App.tsx","watchForeground(AppState, () => auth.onForeground())","watchForeground(AppState, () => undefined)"))
copy("noReset",["sessionRenewCheck"],(controller,"private resetRenewal(): void {\n    this.cancelCheck();","private resetRenewal(): void {"))
copy("no401",["pr200-r4-probe"],("src/api/client.ts","unauthorizedFromStatus: true,",""))
copy("no429",["sessionRenewCheck","sessionRenewSignOut","pr200-approot","pr200-r3-d294"],(controller,"failure.status < 500","failure.status < 429"))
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
        if name.startswith(("base","head")):print(c["failureMessages"][0][:475])

