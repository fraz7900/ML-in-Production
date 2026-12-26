import os,sys,subprocess,pathlib
d=pathlib.Path(__file__).resolve().parent
app=d.parents[1]/"projects/yaarian/apps/mobile"
for label in sys.argv[1:]:
 mode,_,fault=label.partition("-")
 if mode=="moves":mode="probe"
 pattern=dict(saved=r"f5f-s/(wait|check)\.test",probe=r"f5f-s/probe\.test",new=r"__tests__/f5fApp\.test",near=r"__tests__/(f5[bcde]?App|t033-s3e-safety-notice|p2LandByAnswer|callLayer|signedInAppCallLayer|signedInAppPractice)\.test")[mode]
 if label.startswith("moves"):pattern=pattern.replace("probe","moves")
 env=dict(os.environ,FAULT=fault or "none",APPSIDE=str(int(mode in ("near","new"))),TMPDIR=str(d),XDG_CACHE_HOME=str(d/"cache"))
 cmd=["node","../../node_modules/jest/bin/jest.js","--config",str(d/"jest.config.js"),"--runInBand","--no-cache","--clearMocks","--forceExit","--verbose",pattern]
 out=d/(label+".log")
 with out.open("w") as log:
  p=subprocess.run(cmd,cwd=app,env=env,stdout=log,stderr=subprocess.STDOUT,timeout=58)
 print(label,p.returncode,[s for s in out.read_text().splitlines() if s.startswith(("Tests:","Test Suites:","  ●","Time:"))][:15],flush=True)
