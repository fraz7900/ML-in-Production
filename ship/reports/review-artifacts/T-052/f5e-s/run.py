import os,sys,subprocess,pathlib
d=pathlib.Path(__file__).resolve().parent
app=d.parents[1]/"projects/yaarian/apps/mobile"
def run(label,pattern,fault="none",test=".",own=False):
 env=dict(os.environ,FAULT=fault,APPSIDE=str(int(own)),TMPDIR=str(d),XDG_CACHE_HOME=str(d/"cache"),npm_config_cache=str(d/"npm"))
 cmd=["node","../../node_modules/jest/bin/jest.js","--config",str(d/"jest.config.js"),"--runInBand","--no-cache","--clearMocks","--forceExit","--testTimeout=55000",pattern,"-t",test]
 cmd.extend(["--silent=false","--verbose"])
 with (d/(label+".log")).open("w") as log:
  p=subprocess.run(cmd,cwd=app,env=env,stdout=log,stderr=subprocess.STDOUT)
 print(label,p.returncode,[s for s in (d/(label+".log")).read_text().splitlines() if s.startswith(("Tests:","Test Suites:","  ●"))][:12],flush=True)
for f in sys.argv[1:]:
 if f=="saved":run(f,r"f5e-s/(orders|live|profile|q1)\.test",test="retry |Android:|profile cover|P[5-9] |P10 ")
 elif f=="near":run(f,r"__tests__/(f5[bdce]?App|t033-s3e-(answer-limit|opus-r1|safety-notice)|p2LandByAnswer|callLayer|signedInAppCallLayer|signedInAppPractice)\.test",own=True)
 elif f=="old":run(f,r"f5e-s/(probe|more|p_last|p_thanks|p_more|p_asked)\.test",test="^(?!A3 |R2 |same words |older list |no words lost).*")
 elif f.startswith("check"):run(f,r"f5e-s/check\.test","base" if f=="checkbase" else "none")
 elif f.startswith("wait"):run(f,r"f5e-s/wait\.test","base" if f=="waitbase" else "none")
 elif f.startswith("receipt"):run(f,r"f5e-s/receipt\.test","base" if f.endswith("base") else "none")
 elif f in ["noDismiss","noTab","noProfile"]:run(f,r"__tests__/f5[bcde]?App\.test",f,own=True)
 else:run(f,r"__tests__/f5eApp\.test",f,own=True)
