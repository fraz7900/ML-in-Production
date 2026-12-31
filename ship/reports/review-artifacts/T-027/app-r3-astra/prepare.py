from pathlib import Path
import shutil
import subprocess
import sys

root = Path(__file__).resolve().parent
source = root.parents[1] / "projects/yaarian"
app = source / "apps/mobile"
old = Path("/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-027")
for name, head in [("first","ca78fb806"), ("second","1ca328f4e")]:
    folder = root / name
    target = folder / "apps/mobile"
    target.mkdir(parents=True, exist_ok=True)
    for link in [folder/"node_modules",target/"node_modules"]:
        if not link.exists():
            link.symlink_to(source/link.relative_to(folder),target_is_directory=True)
    for part in ["src","__tests__","test-support"]:
        shutil.copytree(app/part,target/part,dirs_exist_ok=True,ignore=shutil.ignore_patterns("EraseFailedScreen.tsx","unfriendAskAgain.test.ts") if name=="first" else shutil.ignore_patterns("EraseFailedScreen.tsx"))
    for file in ["package.json","App.tsx","app.json","tsconfig.json"]:
        shutil.copyfile(app/file,target/file)
    if name=="first":
        for file in ["src/SignedInApp.tsx","src/screens/DiscoveryScreen.tsx","src/screens/ProfileScreen.tsx","src/viewmodel/unfriend.ts","__tests__/unfriend.test.ts","__tests__/f5App.test.ts","__tests__/f5bApp.test.ts","__tests__/f5cApp.test.ts"]:
            (target/file).write_bytes(subprocess.check_output(["git","show",head+":projects/yaarian/apps/mobile/"+file]))
    for reviewer, file in [("app-r2-astra","extra"),("app-r2-astra","session"),("app-r2-astra","chatReview"),("app-r2-opus","zzProbe2O"),("app-r1-opus","zzProbeO")]:
        file += ".test.ts"
        shutil.copyfile(old/reviewer/file, target/"__tests__"/file)

