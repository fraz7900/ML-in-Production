"""Run only under reviewer A's flock. Save the actual observations, then restore the copies."""
from pathlib import Path
import subprocess
root=Path(__file__).resolve().parent
app=root/"second/apps/mobile"
signed=app/"src/SignedInApp.tsx"
store=app/"src/viewmodel/unfriend.ts"

def probe(name,file,edits,tests,pattern):
    original=file.read_text()
    changed=original
    for old,new in edits:
        assert changed.count(old)==1
        changed=changed.replace(old,new)
    try:
        file.write_text(changed)
        paths=["__tests__/"+t+".test.ts" for t in tests]
        r=subprocess.run(["npm","test","--","--runInBand","--runTestsByPath",*paths,"-t",pattern],cwd=app,text=True,capture_output=True,timeout=100)
        output=r.stdout+r.stderr
        (root/(name+".txt")).write_text(output)
        print(name,r.returncode,[row.strip() for row in output.splitlines() if "●" in row or "Tests:" in row],flush=True)
    finally:
        file.write_text(original)
probe("equal",signed,[("friendsAnsweredAt.current > (said?.asked ?? 0)","friendsAnsweredAt.current >= (said?.asked ?? 0)")],["extra4"],"481:")
probe("answered",signed,[("const asked = friendsAsked.current;","const asked = friendsAnsweredAt.current;")],["extra4"],"481:")
probe("current",store,[],["extra4","delta","zzProbe3O"],"482:|481:|revisit|visited and left|491:|two remounts|fresh omission")
probe("priorGuard",store,[("import { canForgetAsked,","import { canForgetAsked, canForgetFriend,"),("forgetFriend(key, friend);","if (canForgetFriend(key, friend, startedAt)) forgetFriend(key, friend);")],["extra4","delta","zzProbe3O"],"482:|revisit|visited and left")
