from pathlib import Path
import subprocess
import sys


artifacts = Path(__file__).resolve().parent
repo = artifacts.parents[1]
app = "c137fb0e867eb73ab593b3354cd0a8880493c350"
main = "5327c9ca7263bcb29bbaa4c9c1f5277793e410fe"
mobile = "projects/yaarian/apps/mobile"
backend = "projects/yaarian/services/backend"
shared = "projects/yaarian/packages/shared"
step = sys.argv[1]


def git(*args, record=True):
    command = ["git", *args]
    result = subprocess.run(command, cwd=repo, capture_output=True, text=True)
    evidence = f"$ {' '.join(command)}\n{result.stdout}{result.stderr}[exit {result.returncode}]\n"
    if record:
        with (artifacts / "steps.txt").open("a") as log:
            log.write(evidence)
        print(evidence, end="")
    if result.returncode:
        raise SystemExit(result.returncode)
    return result.stdout


with (artifacts / "steps.txt").open("a") as log:
    log.write(f"\n{step}\n")
if step == "Preflight":
    assert not git("ls-tree", "-r", "--name-only", app, "--", f"{mobile}/a7c-check.tmp",
                   f"{mobile}/src/screens/EraseFailedScreen.tsx")
    git("hash-object", f"{mobile}/a7c-check.tmp", f"{mobile}/src/screens/EraseFailedScreen.tsx")
elif step == "Step 2 precondition":
    git("diff", "--quiet", "acbbdab6", "fdbfc5f8")
elif step == "Step 3 conflict resolution":
    def changed_lines(diff):
        return [line[1:] for line in diff.splitlines()
                if line.startswith(("+", "-")) and not line.startswith(("+++", "---"))]

    squash = changed_lines(git("diff", "fdbfc5f8", "--", "PROJECT.md"))
    pinned = changed_lines(git("diff", main, "--", "PROJECT.md"))
    assert len(squash) == 4
    assert sum(line.startswith("- Privacy:") for line in squash) == 2
    assert sum(line.startswith("- Critical paths") for line in squash) == 2
    assert len(pinned) == 2 and all(line.startswith("- Critical paths") for line in pinned)
    git("diff", "--exit-code", main, "--", "docs/threat-model.md", "projects/yaarian/infra/docker-compose.yml")
    git("diff", "--check", "HEAD")
    tracked = git("ls-files", "-z", record=False)
    for path in set(tracked.split("\0")) - {""}:
        file = repo / path
        if file.is_file() and not file.is_symlink():
            assert not any(line.startswith((b"<<<<<<< ", b">>>>>>> ")) for line in file.read_bytes().splitlines()), path
    assert b"\n=======\n" not in (repo / "PROJECT.md").read_bytes()
    with (artifacts / "steps.txt").open("a") as log:
        log.write("Checked tracked files for conflict markers. None remain.\n")
else:
    git("show", "-s", "--format=%h %P %s", "HEAD")
    if step in {"Step 1", "Step 2"}:
        assert not git("diff", "HEAD^1", "HEAD")
    elif step == "Step 3":
        added = git("diff", "--name-status", "HEAD^1", "HEAD")
        expected = git("diff", "--name-status", "fdbfc5f8", "origin/main")
        assert added == expected == ("M\tPROJECT.md\nM\tdocs/threat-model.md\n"
                                     "M\tprojects/yaarian/infra/docker-compose.yml\n")
        git("diff", "--exit-code", main, "HEAD", "--", "docs/threat-model.md", "projects/yaarian/infra/docker-compose.yml")
        git("diff", "--numstat", main, "HEAD", "--", "PROJECT.md")
    elif step == "Step 4":
        git("diff", "--name-status", app, "HEAD", "--", mobile)
        git("diff", "--name-status", "701b94a2", "HEAD", "--", backend)
        git("diff", "--name-status", "701b94a2", "HEAD", "--", shared)
        git("diff", "--name-status", "4967cfd0", "HEAD", "--", shared)
        git("status", "--short")
        git("hash-object", f"{mobile}/a7c-check.tmp", f"{mobile}/src/screens/EraseFailedScreen.tsx")
    else:
        raise SystemExit("Unknown check step")
