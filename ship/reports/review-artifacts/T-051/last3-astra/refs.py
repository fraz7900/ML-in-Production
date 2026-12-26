import json,pathlib
D=pathlib.Path(__file__).parent
lines={48:{565:344,579:188,626:336,628:25,681:372},52:{401:53,416:89,446:156,451:128,456:176,458:84,496:101,497:124},54:{91:122,92:64,93:220,95:270,72:184,73:59,74:238,106:257},55:{101:138,102:406,103:133,104:155,116:82,117:124,118:153,156:104,157:163,158:494,191:138}}
files={(48,565):"session/authController.ts",(48,579):"viewmodel/safetyOutbox.ts",(52,456):"SignedInApp.tsx",(52,458):"screens/ProfileScreen.tsx"}
tests={(48,565):"app-last-q/q/open565.test.ts, open565.log and old565.log",(48,663):"app-last-q/q/postlift.test.ts and missMarkControl.log",(48,628):"app-last-q/q/more.test.ts and more.log",(55,101):"app-last-q/q/more.test.ts and more.log",(55,158):"app-last-q/q/more.test.ts and more.log",(48,662):"app-last-q/q/astra.test.ts, final-probes.log and baseAuth.log",(52,456):"app-last-q/q/astra.test.ts and final-probes.log"}
for t in lines:
 path=D.parent/f't0{t}-last3-astra-r2.json'
 result=json.loads(path.read_text())
 for r in result['findings']:
  n=int(r['id'].split('-')[-1])
  assert r["id"]==f"F-T-0{t}-{n}"
  if n in lines[t]:r["line"]=lines[t][n]
  if (t,n) in files:r["file"]="projects/yaarian/apps/mobile/src/"+files[t,n]
  if (t,n) in tests:r["test"]="data/last3-astra/"+tests[t,n]
  if (t,n)==(48,579):r["title"]="A person report still clears another message form’s words"
  if (t,n)==(48,662):r["class"]="regression"
  if (t,n)==(52,456):
   r["class"]="pre-existing"
   r["title"]="Friends and chat still announce background failures over good lists"
  if (t,n)==(55,206):r["evidence"]=r["evidence"].replace("real Android-mode AppRoot","real React AppRoot with simulated Android events")
  if (t,n)==(52,458):r["title"]="LatestOnly callers using isCurrent retain every completed read"
  assert r['line']<=len((D.parents[1]/r['file']).read_text().splitlines())
  assert r['decision']==None and r['status'] in ('open','fixed','regressed')
  assert r['evidence'].startswith(('[ordinary mistake]','[missing context]'))
 path.write_text(json.dumps(result,indent=2,ensure_ascii=False)+'\n')
 print(t,len(result["findings"]),[(r["id"],r["severity"]) for r in result["findings"] if r["status"]!="fixed"])
