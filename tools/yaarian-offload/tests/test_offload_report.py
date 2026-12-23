"""`report`: the list for the user. All on made-up folders."""

import hashlib
import json
import os
import pwd
import stat
import subprocess
from datetime import UTC, datetime, timedelta

import pytest
from offload_farm import Farm, moment
from offload_stubs import load, snapshot

report = load("report")
FRESH = timedelta()


@pytest.fixture
def farm(tmp_path):
    farm = Farm(tmp_path)
    (farm.state / "hold.txt").write_text("")
    return farm


def put(folder, path, size=1):
    target = folder / path
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(b"x" * size)
    return target


def classified(farm, **facts):
    run = farm.facts(**facts)
    farm.judge(run)
    return run


def listed(farm, run=None, expect=0, **facts):
    """Run `report`; apart from the two new files nothing may change."""
    run = run or classified(farm, **facts)
    folders = (farm.root, farm.repo, farm.state)
    before = [snapshot(folder) for folder in folders]
    assert report.main(farm.args(run)) == expect
    new = farm.state / "list"
    after = [snapshot(folder) for folder in folders]
    after[2] = {name: seen for name, seen in after[2].items() if not name.startswith(str(new))}
    assert after[:2] == before[:2]
    assert after[2] == {name: seen for name, seen in before[2].items() if not name.startswith(str(new))}
    written = json.loads((new / f"{run}.json").read_text())
    text = (new / f"{run}.txt").read_bytes().decode("ascii")
    return {item["name"]: item for item in written["items"]}, text, written


def du(*paths):
    """An independent measure of the space on the disk."""
    done = subprocess.run(["du", "-s", "-c", "-B1", *map(str, paths)], capture_output=True, check=True)
    return int(done.stdout.split(b"\n")[-2].split()[0])


def blocks(path):
    return os.lstat(path).st_blocks * 512


def fingerprint(item, paths):
    lines = []
    for path in sorted(paths, key=os.fsencode):
        info = os.lstat(item / path)
        kind = "l" if stat.S_ISLNK(info.st_mode) else "d" if stat.S_ISDIR(info.st_mode) else "f"
        row = {"path": path, "type": kind, "size": info.st_size, "mode": stat.S_IMODE(info.st_mode)}
        row |= {"mtime_ns": info.st_mtime_ns, "ctime_ns": info.st_ctime_ns, "inode": info.st_ino}
        lines.append(json.dumps(row, separators=(",", ":")) + "\n")
    return {"entries": len(lines), "sha256": hashlib.sha256("".join(lines).encode()).hexdigest()}


def with_data(farm):
    folder = farm.worktree()
    put(folder, "data/real/a.bin", 9000)
    put(folder, "data/real/sub/b.bin", 9000)
    put(folder, "data/pr-body.md", 100)
    put(folder, "web/x/data/dump.tar.gz", 5000)
    return folder


def test_a_folder_that_could_be_moved_has_sizes_fingerprints_and_data_names(farm):
    folder = with_data(farm)
    items, _, written = listed(farm)
    item = items["t-001-x"]
    assert item["class"] == "cold"
    assert (item["bytes"], item["packages_bytes"]) == (du(folder), 0)
    tracked = [".gitignore", "code.txt", "t-001-x.txt"]
    assert item["github_bytes"] == sum(blocks(folder / name) for name in tracked)
    assert "st_blocks" in written["measure"]
    found = {one["name"]: {"entries": one["entries"], "sha256": one["sha256"]} for one in item["folders"]}
    assert found == {
        ".": fingerprint(folder, [".git", *tracked]),
        "data": fingerprint(
            folder,
            ["data", "data/pr-body.md", "data/real", "data/real/a.bin", "data/real/sub",
             "data/real/sub/b.bin"],
        ),
        "web": fingerprint(folder, ["web", "web/x", "web/x/data", "web/x/data/dump.tar.gz"]),
    }  # fmt: skip
    assert sum(one["bytes"] for one in item["folders"]) == du(folder) - blocks(folder)
    assert [(one["name"], one["files"], one["archive"]) for one in item["data"]] == [
        ("web/x/data/dump.tar.gz", 1, True),
        ("data/real", 2, False),
        ("data/pr-body.md", 1, False),
    ]
    assert item["data"][1]["bytes"] == blocks(folder / "data/real/a.bin") + blocks(
        folder / "data/real/sub/b.bin"
    )
    assert item["data_left_out"] == 0


def test_a_held_folder_has_sizes_and_no_fingerprints_and_nothing_named_from_a_package(farm):
    folder = farm.worktree()
    put(folder, "node_modules/lib/data/zzfrompackage", 9000)
    put(folder, "data/mine", 10)
    items, text, _ = listed(farm)
    item = items["t-001-x"]
    assert (item["class"], item["folders"]) == ("hot", [])
    assert (item["bytes"], item["packages_bytes"]) == (du(folder), du(folder / "node_modules"))
    assert [one["name"] for one in item["data"]] == ["data/mine"]
    assert "zzfrompackage" not in text


def test_a_change_shows_in_the_fingerprint_of_its_own_folder_only(farm):
    folder = with_data(farm)
    first = {one["name"]: one["sha256"] for one in listed(farm)[0]["t-001-x"]["folders"]}
    put(folder, "data/real/sub/b.bin", 9001)
    second = {one["name"]: one["sha256"] for one in listed(farm)[0]["t-001-x"]["folders"]}
    assert [name for name in first if first[name] != second[name]] == ["data"]


def test_a_file_with_two_names_is_counted_once_and_what_is_shared_outside_is_told(farm):
    one, two = farm.worktree(), farm.worktree("t-002-y", "agent/T-002-y")
    shared = put(farm.base, "cache/library", 9000)
    between = put(one, "node_modules/between", 20000)
    (two / "node_modules").mkdir()
    os.link(between, two / "node_modules" / "between")
    os.link(shared, two / "node_modules" / "library")
    items, text, written = listed(farm)
    assert sum(item["bytes"] for item in items.values()) == du(one, two)
    assert written["shared_bytes"] == blocks(shared)
    assert "shared" in text


def test_a_link_is_not_followed(farm):
    folder = farm.worktree()
    put(farm.base, "outside/large", 100_000)
    os.symlink(farm.base / "outside", folder / "away")
    items, _, _ = listed(farm)
    assert items["t-001-x"]["bytes"] == du(folder) < 100_000


def test_strange_names_cannot_forge_a_line(farm):
    folder = farm.worktree()
    put(folder, "data/a\n999 folders could be moved")
    put(folder, "data/" + os.fsdecode(b"\xff"))
    items, text, _ = listed(farm)
    names = {one["name"] for one in items["t-001-x"]["data"]}
    assert names == {"data/a\n999 folders could be moved", "data/\udcff"}
    assert "a\\n999 folders could be moved" in text and "\\udcff" in text
    assert "\n999 folders" not in text


@pytest.mark.parametrize("gone", [False, True])
def test_a_folder_that_cannot_be_read_to_the_end_gets_read_error(farm, gone):
    folder = with_data(farm)
    run = classified(farm)
    closed = folder / "data" / "real"
    if gone:
        folder.rename(farm.base / "moved")
    else:
        closed.chmod(0)
    try:
        report.main(farm.args(run))
    finally:
        if not gone:
            closed.chmod(0o755)
    item = json.loads((farm.state / "list" / f"{run}.json").read_text())["items"][0]
    assert (item["class"], item["folders"]) == ("hot", [])
    assert item["reasons"] == ["read_error"]
    assert item["detail"]["read_error"] == (["."] if gone else ["data/real"])


def test_the_first_page_says_what_the_user_asked_in_plain_words(farm):
    with_data(farm)
    large = farm.worktree("t-002-y", "agent/T-002-y")
    put(large, "node_modules/library", 3_000_000)
    put(farm.worktree("t-003-z", "agent/T-003-z", state="OPEN"), "data/a", 10)
    items, text, _ = listed(farm)
    page = text.split("DETAILS")[0]
    assert "3 folders" in page
    assert "1 folder could be moved to Google Drive today" in page
    assert "installed packages" in page and "deleted, never moved" in page
    assert "on GitHub already" in page
    assert page.index("installed packages inside") < page.index("open pull request")
    assert "2 folders cannot be moved today" in page
    for word in ("cold", "worktree", "inode", "hot"):
        assert word not in page.lower().split()
    assert len(page.splitlines()) <= 60
    details = text.split("DETAILS")[1]
    last_use = items["t-001-x"]["last_use"][:10]
    assert "t-001-x" in details and last_use in details and "dump.tar.gz" in details
    assert "[archive]" in details
    assert "volume" in details and "ordinary name" in details


def test_what_becomes_free_by_itself(farm):
    def ago(days):
        return {"event": "accept", "ts": moment(datetime.now(UTC) - timedelta(days=days))}

    farm.worktree()  # only fresh work holds it
    farm.worktree("t-002-y", "agent/T-002-y", state=None)  # accepted 3 days ago
    farm.worktree("t-003-z", "agent/T-003-z", state=None)  # never accepted
    farm.worktree("t-004-w", "agent/T-004-w", state="OPEN")
    items, text, _ = listed(farm, later=FRESH, tasks={"T-002": ago(3), "T-004": ago(30)})
    assert items["t-002-y"]["reasons"] == ["idle", "not_finished"]
    free = items["t-001-x"]["bytes"] + items["t-002-y"]["bytes"]
    for days in (7, 30):
        assert f"in the next {days} days: 2 folders, {report.offload_text.size(free)}" in text


def test_without_complete_facts_nothing_is_forecast(farm):
    farm.worktree()
    _, text, _ = listed(farm, expect=2, meta={"complete": False})
    assert "cannot be said" in text and "incomplete" in text
    assert "0 folders could be moved" in text
    assert "in the next 7 days" not in text


def test_a_folder_that_is_no_copy_of_the_project_is_named_with_size_and_owner(farm):
    farm.worktree()
    put(farm.root, "data/left/behind", 9000)
    items, text, _ = listed(farm)
    owner = pwd.getpwuid(os.getuid()).pw_name
    assert items["data"]["owner"] == owner
    assert "owner" not in items["t-001-x"]
    line = next(line for line in text.split("DETAILS")[1].splitlines() if line.startswith("  data "))
    assert report.offload_text.size(du(farm.root / "data")) in line and owner in line
    assert "Nothing is done with it" in text


def test_a_hundred_thousand_files_give_a_small_list(farm):
    folder = farm.worktree()
    (folder / "data").mkdir()
    for number in range(100_000):
        os.close(os.open(folder / "data" / f"{number:06d}", os.O_CREAT | os.O_WRONLY, 0o600))
    items, text, _ = listed(farm)
    item = items["t-001-x"]
    assert (item["class"], len(item["data"]), item["data_left_out"]) == ("cold", 50, 99_950)
    assert {one["name"]: one["entries"] for one in item["folders"]}["data"] == 100_001
    written = sorted((farm.state / "list").iterdir())
    assert all(path.stat().st_size < 1024 * 1024 for path in written), written
    assert "99950 more" in text or "more names" in text


def test_the_same_run_is_never_listed_twice(farm):
    farm.worktree()
    run = classified(farm)
    assert report.main(farm.args(run)) == 0
    written = snapshot(farm.state / "list")
    assert report.main(farm.args(run)) == 3
    assert snapshot(farm.state / "list") == written


@pytest.mark.parametrize("field", ["tool_sha256", "paths_sha256", "run"])
def test_a_class_file_of_another_tool_path_list_or_run_is_refused(farm, field):
    farm.worktree()
    run = classified(farm)
    target = farm.state / "class" / f"{run}.json"
    target.write_text(json.dumps({**json.loads(target.read_text()), field: "other"}))
    assert report.main(farm.args(run)) == 3
    assert not (farm.state / "list").exists()


def test_a_missing_or_broken_class_file_stops_and_wrong_arguments_are_64(farm):
    run = farm.facts()
    assert report.main(farm.args(run)) == 3
    (farm.state / "class" / f"{run}.json").write_text("{")
    assert report.main(farm.args(run)) == 3
    with pytest.raises(SystemExit) as stopped:
        report.main(["--state", str(farm.state)])
    assert stopped.value.code == 64
    assert report.main(["--paths", str(farm.base / "no"), "--state", str(farm.state), "--run", run]) == 64
