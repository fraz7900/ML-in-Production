import os,sys,subprocess,pathlib
d=pathlib.Path(__file__).resolve().parent
app=d.parents[1]/"projects/yaarian/apps/mobile"
def run(label,pattern,fault="none",test=".",own=False):
 env=dict(os.environ,FAULT=fault,APPSIDE=str(int(own)),TMPDIR=str(d),XDG_CACHE_HOME=str(d/"cache"),npm_config_cache=str(d/"npm"))
 cmd=["node","../../node_modules/jest/bin/jest.js","--config",str(d/"jest.config.js"),"--runInBand","--no-cache","--forceExit","--testTimeout=55000",pattern,"-t",test]
 cmd.extend(["--silent=false","--verbose"])
 with (d/(label+".log")).open("w") as log:
  p=subprocess.run(cmd,cwd=app,env=env,stdout=log,stderr=subprocess.STDOUT)
 print(label,p.returncode,[s for s in (d/(label+".log")).read_text().splitlines() if s.startswith(("Tests:","Test Suites:","  ●"))][:12],flush=True)
for f in sys.argv[1:]:
 if f=="saved":run(f,r"f5d-s/(orders|live|profile|q1)\.test",test="retry |Android:|profile cover|P[5-9] |P10 ")
 elif f=="near":run(f,r"__tests__/(f5[bdc]?App|t033-s3e-(answer-limit|opus-r1|safety-notice)|p2LandByAnswer|callLayer|signedInAppCallLayer|signedInAppPractice)\.test",own=True)
 elif f.startswith("probe"):run(f,r"f5d-s/probe\.test","old" if f.endswith("old") else "none")
 elif f.startswith("receipt"):run(f,r"f5d-s/receipt\.test","base" if f.endswith("base") else "none")
 else:run(f,r"__tests__/f5dApp\.test",f,own=True)
