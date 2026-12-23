"""`classify`: names, what lies on disk, and who is using it. All on made-up folders."""

import json
import os
import shutil
import stat
import subprocess
import sys
import time

import pytest
from offload_farm import Farm, rules
from offload_stubs import TOOL, load

classify = load("classify")
PATHS = json.loads((TOOL / "paths.json").read_text())


@pytest.fixture
def farm(tmp_path):
    farm = Farm(tmp_path)
    (farm.repo / ".git" / "info" / "exclude").write_text("__pycache__/\n.coverage\n")
    (farm.state / "hold.txt").write_text("")
    return farm


def put(folder, path, text="x"):
    target = folder / path
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(text)
    return target


def link(folder, path, target):
    (folder / path).parent.mkdir(parents=True, exist_ok=True)
    os.symlink(target, folder / path)


def _fifo(folder):
    put(folder, "data/a")
    os.mkfifo(folder / "data" / "pipe")


def _socket(folder):
    put(folder, "data/a")
    os.mknod(folder / "data" / "sock", stat.S_IFSOCK | 0o600)


def _xattr(folder):
    os.setxattr(put(folder, "data/noted"), "user.note", b"x")


def _hard_link(folder):
    os.link(put(folder, "data/one"), folder / "data" / "two")


@pytest.mark.parametrize(
    "spoil, code, detail",
    [
        (lambda f: put(f, "x.log"), "unknown_ignored", ["x.log"]),
        (lambda f: put(f, "data/other/.git/HEAD"), "nested", ["data/other/.git"]),
        (lambda f: put(f, "data/other/.git"), "nested", ["data/other/.git"]),
        (lambda f: link(f, "data/out", "/etc/hostname"), "link_out", ["data/out"]),
        (lambda f: link(f, "data/up", "../../t-002-x"), "link_out", ["data/up"]),
        (_fifo, "special_file", ["data/pipe"]),
        (_socket, "special_file", ["data/sock"]),
        (_xattr, "xattr", ["data/noted"]),
        (_hard_link, "hard_link", ["data/one", "data/two"]),
        (lambda f: put(f, "data/deep/.env"), "protected", ["data/deep/.env"]),
        (lambda f: put(f, "data/Server.PEM"), "protected", ["data/Server.PEM"]),
        (lambda f: put(f, "data/.claude-account3/note"), "protected", ["data/.claude-account3"]),
        (lambda f: link(f, "data/id_rsa", "a"), "protected", ["data/id_rsa"]),
    ],
)
def test_each_thing_on_disk_gives_its_code(farm, spoil, code, detail):
    spoil(farm.worktree())
    item = farm.judge()[1]["t-001-x"]
    assert (item["reasons"], item["detail"]) == ([code], {code: detail})
    assert item["class"] == ("never" if code == "protected" else "hot")


def test_an_untracked_protected_file_is_changed_and_protected(farm):
    put(farm.worktree(), ".env")
    item = farm.judge()[1]["t-001-x"]
    assert (item["class"], item["reasons"]) == ("never", ["changed", "protected"])


def test_a_tracked_file_with_a_protected_name_is_on_github_already(farm):
    folder = farm.worktree()
    farm.prs[0]["headRefOid"] = farm.heads["agent/T-001-x"] = farm.commit(folder, "api_key.py")
    assert farm.reasons() == []


def test_the_caches_pass_and_an_ignored_log_beside_them_does_not(farm):
    folder = farm.worktree()
    for cache in (".pytest_cache", ".hypothesis", ".ruff_cache", ".mypy_cache"):
        put(folder, f"{cache}/.gitignore", "*\n")
        put(folder, f"{cache}/0.17.7/entry")
    for path in ("dist/out.js", "data/result.csv", "lib/__pycache__/a.pyc", ".coverage"):
        put(folder, path)
    link(folder, "data/inside", "result.csv")
    assert farm.reasons() == []
    put(folder, "x.log")
    item = farm.judge()[1]["t-001-x"]
    assert (item["reasons"], item["detail"]) == (["unknown_ignored"], {"unknown_ignored": ["x.log"]})


@pytest.mark.parametrize("name", ["venv", "node_modules"])
def test_a_file_or_link_that_only_has_the_name_of_a_package_folder_is_still_unknown(farm, name):
    (farm.repo / ".git" / "info" / "exclude").write_text(f"{name}\n")
    folder = farm.worktree()
    if name == "venv":
        put(folder, "tools/venv")
    else:
        link(folder, "tools/node_modules", "..")
    assert farm.reasons() == ["unknown_ignored"]


@pytest.mark.parametrize("package", PATHS["package_names"])
def test_a_package_folder_is_refused_and_nothing_inside_is_named(farm, package):
    put(farm.worktree(), f"data/{package}/inner-secret.pem")
    _, items, written = farm.judge()
    item = items["t-001-x"]
    assert (item["reasons"], item["detail"]) == (["packages"], {"packages": [f"data/{package}"]})
    assert "inner" not in json.dumps(written)


def test_installed_packages_with_a_key_inside_are_named_only_as_a_folder(farm):
    put(farm.worktree(), "web/node_modules/pkg/id_rsa")
    _, items, written = farm.judge()
    item = items["t-001-x"]
    assert (item["reasons"], item["detail"]) == (["packages"], {"packages": ["web/node_modules"]})
    assert "id_rsa" not in json.dumps(written)


def test_every_protected_pattern_is_found_also_in_capitals(tmp_path):
    names = [pattern.replace("*", "x") for pattern in PATHS["protected_names"]]
    for folder, spelled in (("lower", names), ("upper", [name.upper() for name in names])):
        for name in [*spelled, "notes.txt"]:
            put(tmp_path / folder, f"data/{name}")
        found = rules.Findings(PATHS["package_names"])
        rules.walk(str(tmp_path / folder), set(), found, PATHS["protected_names"])
        assert found.reasons == {"protected"}
        assert found.paths == {"protected": {f"data/{name}" for name in spelled}}


def test_a_folder_that_cannot_be_read_refuses_this_item_only(farm):
    folder = farm.worktree()
    farm.worktree("t-002-x", "agent/T-002-x")
    put(folder, "data/closed/a")
    (folder / "data" / "closed").chmod(0)
    try:
        items = farm.judge()[1]
    finally:
        (folder / "data" / "closed").chmod(0o755)
    assert (items["t-001-x"]["reasons"], items["t-002-x"]["reasons"]) == (["read_error"], [])


@pytest.mark.parametrize(
    "name, branch, code, kind",
    [
        ("t-033-200-review-opus", "agent/T-033-x", "keep", "hot"),
        ("t-022-pnpm", "agent/T-022-x", "keep", "hot"),
        ("t-001-X", "agent/T-001-x", "name", "never"),
        ("t-001_x", "agent/T-001-x", "name", "never"),
    ],
)
def test_the_name_of_the_folder(farm, name, branch, code, kind):
    farm.worktree(name, branch)
    item = farm.judge()[1][name]
    assert (item["reasons"], item["class"]) == ([code], kind)


def test_a_name_in_hold_txt_is_held_and_a_left_over_folder_is_reported(farm):
    farm.worktree()
    (farm.root / ".offload-t-001-x-abc").mkdir()
    (farm.state / "hold.txt").write_text("other\n t-001-x \n")
    _, items, written = farm.judge()
    assert items["t-001-x"]["reasons"] == ["hold"]
    assert items[".offload-t-001-x-abc"]["class"] == "never"
    assert "name" in items[".offload-t-001-x-abc"]["reasons"]
    assert any(".offload-t-001-x-abc" in warning for warning in written["warnings"])


@pytest.mark.parametrize(
    "age_hours, missing, warned", [(0, False, False), (25, False, True), (0, True, True)]
)
def test_a_missing_or_old_hold_txt_warns_and_changes_no_class(farm, age_hours, missing, warned):
    farm.worktree()
    hold = farm.state / "hold.txt"
    then = time.time() - age_hours * 3600
    os.utime(hold, (then, then))
    if missing:
        hold.rename(farm.base / "hold.away")
    _, items, written = farm.judge()
    assert items["t-001-x"]["class"] == "cold"
    assert any("hold.txt" in warning for warning in written["warnings"]) is warned
    assert any("named volume" in warning for warning in written["warnings"])


def test_a_link_in_place_of_the_folder_is_never(farm):
    folder = farm.worktree()
    folder.rename(farm.base / "moved")
    os.symlink(farm.base / "moved", folder)
    item = farm.judge()[1]["t-001-x"]
    assert item["class"] == "never" and "link_path" in item["reasons"]


def test_a_folder_of_another_user_is_never(farm):
    farm.worktree()
    item = farm.judge(options={"uid": os.getuid() + 1})[1]["t-001-x"]
    assert (item["reasons"], item["class"]) == (["owner"], "never")


@pytest.mark.parametrize(
    "point, reasons",
    [("{item}", ["mount"]), ("{item}/data\\040dir", ["mount"]), ("{item}-other", []), ("{root}", [])],
)
def test_a_mount_at_or_below_the_folder(farm, point, reasons):
    folder = farm.worktree()
    shown = point.format(item=folder, root=farm.root)
    table = put(farm.base, "mountinfo", f"36 35 98:0 / {shown} rw shared:1 - ext4 /dev/x rw\n")
    assert farm.judge(options={"mountinfo": str(table)})[1]["t-001-x"]["reasons"] == reasons


def test_the_sandbox_bind_for_the_class_file_is_not_taken_for_a_mount(tmp_path):
    """The state folder may lie inside a worktree; the sandbox then mounts its class folder there."""
    table = put(
        tmp_path, "mountinfo", "1 0 8:1 / /x/data/class rw - ext4 d rw\n2 0 8:1 / /y rw - ext4 d rw\n"
    )
    assert rules.mount_points(str(table), "/x/data/class") == {"/y"}


def test_another_device_inside_the_folder_is_a_mount(farm):
    folder = farm.worktree()
    (folder / "data").mkdir()
    run = farm.facts()
    if not shutil.which("bwrap"):
        pytest.skip("bwrap is not installed on this machine")
    prefix = [*classify.sandbox(str(farm.state / "class")), "--tmpfs", str(folder / "data")]
    if subprocess.run([*prefix, "true"], capture_output=True).returncode:
        pytest.skip("bwrap cannot make a sandbox on this machine (user namespaces are restricted)")
    # An empty mount table: only the device numbers can tell.
    code = (
        "import sys; sys.path.insert(0, sys.argv[1]); import rules; "
        "sys.exit(rules.main(sys.argv[2:], mountinfo='/dev/null'))"
    )
    done = subprocess.run([*prefix, sys.executable, "-I", "-c", code, str(TOOL), *farm.args(run)])
    assert done.returncode == 0
    written = json.loads((farm.state / "class" / f"{run}.json").read_text())
    assert written["items"][0]["reasons"] == ["mount"]


USED = ["{item}", "{item}/data/file"]
FREE = ["{root}", "/", "{item}-other", "{root}/t-002-y"]


@pytest.mark.parametrize("path, used", [(p, True) for p in USED] + [(p, False) for p in FREE])
def test_a_process_at_or_below_the_folder(farm, path, used):
    folder = farm.worktree()
    reasons = farm.reasons(in_use=[path.format(item=folder, root=farm.root)])
    assert reasons == (["in_use"] if used else [])


@pytest.mark.parametrize(
    "path, used",
    [(p, True) for p in [*USED, "{root}", "{base}", "/", "{base}/to-base"]]
    + [(p, False) for p in ["{item}-other", "{root}/t-002-y", "/var/lib/docker/volumes/v/_data"]],
)
def test_a_container_mount_at_below_or_above_the_folder(farm, path, used):
    folder = farm.worktree()
    os.symlink(farm.base, farm.base / "to-base")
    reasons = farm.reasons(containers=[path.format(item=folder, root=farm.root, base=farm.base)])
    assert reasons == (["container"] if used else [])


def test_each_reason_has_its_own_list_cut_on_its_own(farm):
    folder = farm.worktree()
    for number in range(60):
        put(folder, f"a{number:02}.log")
    put(folder, "data/zz/.netrc")
    item = farm.judge()[1]["t-001-x"]
    assert sorted(item["detail"]) == ["protected", "unknown_ignored"]
    assert item["detail"]["protected"] == ["data/zz/.netrc"]
    assert item["detail"]["unknown_ignored"] == [f"a{number:02}.log" for number in range(50)]
    assert item["detail_left_out"] == {"unknown_ignored": 10}
