"""Same scratch setup as replay.py. Do not capture any audio, print only absolute peaks."""
from pathlib import Path
import shutil,subprocess
root=Path.cwd()
assert root.parts[-2:]==("projects","yaarian") and "data" in root.parts
fail=[]
for label in ["silent","control","tone"]:
    dest=root.parents[1]/("audio-"+label)
    dest.mkdir()
    for sub in ("scripts","services/backend"):
        shutil.copytree(root/sub,dest/sub,ignore=shutil.ignore_patterns('node_modules'))
    shutil.copy(root/"package.json",dest)
    (dest/"node_modules").symlink_to(root/"node_modules",target_is_directory=True)
    f=dest/"scripts/e2e-media.ts"
    src=f.read_text()
    if label=="silent":src=src.replace("await source.captureFrame(frame);","/* neither side supplies samples */")
    old="if (frame.value.data.some((sample) => sample !== 0)) return;"
    assert old in src
    src=src.replace(old,'''const peak=Math.max(...frame.value.data.map(Math.abs));
      if (peak > THRESHOLD) {console.log("ACCEPTED peak",peak); return;}'''.replace("THRESHOLD","1000" if label=="tone" else "0"))
    f.write_text(src)
    proc=subprocess.run(["node","--import","tsx","scripts/e2e-consent-call.ts"],cwd=dest,text=True,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
    (dest/"result.log").write_text(proc.stdout)
    print(label,proc.returncode,[line for line in proc.stdout.splitlines() if line.startswith(("ACCEPTED","PASS LiveKit"))],flush=True)
    if (proc.returncode==0)==(label=="silent"):fail.append(label)
assert not fail,fail
