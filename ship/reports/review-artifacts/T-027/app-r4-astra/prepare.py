from pathlib import Path
import shutil
import subprocess

root = Path(__file__).resolve().parent
mobile = "projects/yaarian/apps/mobile"
app = root.parents[1]/mobile
old = Path("/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-027/")
def git(*args):
    return subprocess.check_output(["git",*args])

for name, head in [("first","59219163a"),("second","45facc108"),("before","1ca328f4e"),("firstold","ca78fb806")]:
    folder = root/name
    target = folder/"apps/mobile"
    target.mkdir(parents=True, exist_ok=True)
    for link in [folder/"node_modules",target/"node_modules"]:
        if not link.exists():
            link.symlink_to(app.parents[1]/link.relative_to(folder),target_is_directory=True)
    for part in ["src","__tests__","test-support"]:
        shutil.copytree(app/part,target/part,dirs_exist_ok=True,ignore=shutil.ignore_patterns("unfriendAskAgain.test.ts") if name.startswith("first") else None)
    for file in ["package.json","App.tsx","app.json","tsconfig.json"]:
        shutil.copyfile(app/file,target/file)
    for path in git("diff","--name-only",head,"HEAD","--",mobile).decode().splitlines():
        if name.startswith("first") and path.endswith("unfriendAskAgain.test.ts"):
            continue
        (target/Path(path).relative_to(mobile)).write_bytes(git("show",head+":"+path))
    tests=target/"__tests__"
    variant="first" if name=="first" else "second"
    shutil.copyfile(old/"app-r3-astra"/f"delta-{variant}.test.ts",tests/"delta.test.ts")
    shutil.copyfile(old/"app-r3-opus/zzProbe3O.test.ts",tests/"zzProbe3O.test.ts")
    if (root/"checks.ts").exists():
        harness=(tests/"delta.test.ts").read_text().split('it("replacement while')[0]
        (tests/"extra4.test.ts").write_text(harness+(root/"checks.ts").read_text())

def delta(start,end):
    lines=git("diff","-U0",start,end).splitlines()
    return [row for row in lines if row.startswith((b"+",b"-",b"diff --git"))]
assert delta("ca78fb806","59219163a")==delta("1ca328f4e","4128c511c")
assert delta("ca78fb806","1ca328f4e")==delta("59219163a","4128c511c")
print("Both parent deltas match, including paths and ordered edits")
