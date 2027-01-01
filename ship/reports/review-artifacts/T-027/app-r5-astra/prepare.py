"""Build reviewer A's isolated app copies and check the merge."""
from pathlib import Path
import subprocess
import shutil

scratch = Path(__file__).resolve().parent
root = scratch.parents[1]
mobile = Path("projects/yaarian/apps/mobile")
evidence = Path("/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-027/app-r4-astra/extra4.test.ts")
first = "7e985235f1e1d68977fdc47a93952b7dccd0fece"
second = "e8eac759eea2dab8a014b9cbd6bee8ec3ceb919a"

def git(*args):
    return subprocess.check_output(["git", *args], cwd=root)

def changes(start, end):
    diff = git("diff", "--no-color", "-U0", start, end)
    return [line for line in diff.splitlines() if line.startswith((b"diff --git", b"+", b"-", b"old mode", b"new mode"))]

assert git("rev-parse","HEAD").decode().strip() == second
assert not git("diff","HEAD","--",str(mobile))
assert changes("59219163a",first) == changes("45facc108","7bc54eb7f")
before = changes("59219163a","45facc108")
after = changes(first,"7bc54eb7f")
assert [s for s in before if s != b"+"] == [s for s in after if s != b"+"]
for path in git("diff","--name-only","59219163a",first).decode().splitlines():
    original = git("show","59219163a:"+path).splitlines(keepends=True)
    changed = git("show",first+":"+path).splitlines(keepends=True)
    expected = git("show","45facc108:"+path)
    assert len(original) == len(changed)
    for i,(old,new) in enumerate(zip(original,changed)):
        if old != new:
            context = b"".join(original[i+1:i+4])
            assert expected.count(old+context) == 1,old
            expected = expected.replace(old+context,new+context)
    assert expected == git("show","7bc54eb7f:"+path)
print("Applying each replacement to 45facc108 reproduces the merged files byte for byte.")
for name, commit in [("first",first), ("second",second)]:
    target = scratch / name / "apps/mobile"
    target.mkdir(parents=True, exist_ok=True)
    for dep in ("node_modules","apps/mobile/node_modules"):
        link = scratch / name / dep
        if not link.exists():
            link.symlink_to(root / "projects/yaarian" / dep, target_is_directory=True)
    for path in git("ls-tree","-r","--name-only",commit,"--",str(mobile)).decode().splitlines():
        relative = Path(path).relative_to(mobile)
        if relative.parts[0] not in ("src","__tests__","test-support","package.json","App.tsx","app.json","tsconfig.json"):
            continue
        dest = target / relative
        dest.parent.mkdir(parents=True, exist_ok=True)
        if commit == second:
            shutil.copyfile(root / path,dest)
        else:
            dest.write_bytes(git("show",commit+":"+path))
    shutil.copyfile(evidence,target / "__tests__/extra4.test.ts")
    assert evidence.read_bytes() == (target / "__tests__/extra4.test.ts").read_bytes()
    print(name,commit,"ready",flush=True)
