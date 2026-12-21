"""From PR root, PYTHONPATH=scripts python3 -m pytest -p no:cacheprovider -q -s <this file>."""
import pytest
from test_restack_verify import git, restack, point_at, evidence, verify, run_record, stub_gh

@pytest.mark.parametrize("case", ["rebase_empty", "reverse", "side", "duplicate", "rename", "wrong_sha"])
def test_additional(tmp_path, monkeypatch, case):
    r = tmp_path
    old, new = restack(r, monkeypatch)
    def g(*args):
        return git(r, *args)
    def merge(tree, left, right):
        return g("commit-tree", tree+"^{tree}", "-p", left, "-p", right, "-m", case)
    if case == "rebase_empty":
        g("switch", "--detach", "main")
        g("cherry-pick", old)
        new = merge("HEAD", "HEAD", "main")
        assert g("rev-parse",new+"^{tree}") == g("rev-parse",new+"^1^{tree}")
    elif case == "reverse":
        new = merge(new, "main", old)
    elif case == "side":
        side = merge("main", "main", old+"^")
        new = merge(new, old, side)
    elif case == "duplicate":
        g("switch", "--detach", new)
        g("revert", "--no-edit", old)
        g("cherry-pick", old)
        new = g("rev-parse","HEAD")
    elif case == "rename":
        g("switch", "main")
        g("mv", "README.md", "lock-sites.ts")
        g("commit", "-qm", "rename")
        g("update-ref", "refs/remotes/origin/main", "HEAD")
        g("switch", "--detach", old)
        g("merge", "--no-ff", "-qm", "merge main", "main")
        new = g("rev-parse","HEAD")
    heads = point_at(r, monkeypatch, old, new)
    if case == "wrong_sha":
        stub_gh(r, monkeypatch, [run_record(old, name, i, "success") for i,name in enumerate(("check","yaarian"),1)])
    code = verify(r, monkeypatch, heads)
    print(case, code, g("rev-list","--parents","-1",new), "main",g("rev-parse","main"))
    if code != 2:
        checks = evidence(r,new)["checks"]
        print({k:v["passed"] for k,v in checks.items()})
        if case == "rename":
            assert "lock-sites.ts" in checks["disjoint_areas"]["inputs"]["protected_paths"]
    assert code == (2 if case == "wrong_sha" else 1)
