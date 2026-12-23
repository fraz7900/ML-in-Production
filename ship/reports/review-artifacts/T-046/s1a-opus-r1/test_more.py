"""Second batch of reviewer probes. RED means a hole. Made-up folders only (tmp_path)."""

import ctypes
import json
import os
import subprocess
import sys
import time
from datetime import timedelta
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools/yaarian-offload/tests"))
from offload_farm import Farm, git, rules  # noqa: E402
from offload_stubs import CONTAINER, World, answer, load, pull, snapshot  # noqa: E402
from test_offload_no_delete import violations  # noqa: E402

LATER = timedelta(days=30)
collect = load("collect")
classify = load("classify")


@pytest.fixture
def farm(tmp_path):
    return Farm(tmp_path)


@pytest.fixture
def world(tmp_path, monkeypatch):
    return World(tmp_path, monkeypatch)


def verdict(farm, name="t-001-x", **facts):
    code, items, _ = farm.judge(later=LATER, **facts)
    return items[name]["class"], items[name]["reasons"], items[name]["detail"]


def test_clean_filter_reasons(farm):
    folder = farm.worktree()
    git(farm.repo, "config", "filter.strip.clean", "grep -v ^OUTPUT")
    (farm.repo / ".git/info/attributes").write_text("code.txt filter=strip\n")
    (folder / "code.txt").write_text("made up\nOUTPUT of three hours of computing\n")
    assert git(folder, "diff", "--stat") == ""
    assert verdict(farm)[0] != "cold", verdict(farm)


def test_bare_repository_without_hard_links(farm):
    folder = farm.worktree()
    (folder / "data").mkdir()
    bare = folder / "data" / "backup.git"
    git(farm.repo, "clone", "-q", "--bare", "--no-hardlinks", str(farm.repo), str(bare))
    found = verdict(farm)
    assert found[0] != "cold", found


def test_autostash_in_the_sandboxed_program_too(farm):
    """The whole way: classify, bwrap, rules."""
    folder = farm.worktree()
    (folder / "code.txt").write_text("a day of work\n")
    env = {**os.environ, "GIT_SEQUENCE_EDITOR": "sed -i s/^pick/edit/"}
    who = ["-c", "user.name=a", "-c", "user.email=a@b.invalid"]
    command = ["git", "-C", str(folder), *who, "rebase", "-i", "--autostash", "HEAD~1"]
    subprocess.run(command, env=env, check=True, capture_output=True)
    run = farm.facts(later=LATER)
    done = subprocess.run([sys.executable, "-I", classify.__file__, *farm.args(run)], capture_output=True)
    assert done.returncode == 0, done.stderr
    item = json.loads((farm.state / "class" / f"{run}.json").read_text())["items"][0]
    assert item["class"] != "cold", item


# --- a process that other programs of the same user may not read -----------------


def test_a_process_of_ours_that_forbids_reading_is_named(world):
    """PR_SET_DUMPABLE=0 (ssh-agent, gpg-agent, hardened tools): /proc/<pid> then belongs to root."""
    code = (
        "import ctypes, sys, time\nctypes.CDLL(None).prctl(4, 0, 0, 0, 0)\n"
        "print('ready', flush=True)\ntime.sleep(20)\n"
    )
    item = world.root / "t-001-x"
    process = subprocess.Popen([sys.executable, "-c", code], cwd=item, stdout=subprocess.PIPE)
    try:
        assert process.stdout.readline() == b"ready\n"
        found = collect.in_use(Path("/proc"), os.getuid(), str(world.root))
        assert str(item) not in found["paths"]
        assert process.pid in found["own_unreadable"], (found["unreadable"], found["own_unreadable"])
    finally:
        process.kill()
        process.wait()


def test_a_process_inside_its_own_sandbox_is_seen(world):
    item = world.root / "t-001-x"
    command = ["bwrap", "--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc", "--unshare-pid"]
    command = ["/usr/bin/bwrap", *command[1:], "--bind", str(item), str(item), "--chdir", str(item)]
    process = subprocess.Popen([*command, "/usr/bin/sleep", "20"])
    try:
        time.sleep(0.7)
        assert process.poll() is None
        assert str(item) in collect.in_use(Path("/proc"), os.getuid(), str(world.root))["paths"]
    finally:
        process.kill()
        process.wait()


# --- partial answers, exit codes, hanging ------------------------------------------


def test_a_hanging_command_stops_the_run(world, monkeypatch):
    (world.bin / "gh").write_text(f"#!{sys.executable} -I\nimport time\ntime.sleep(30)\n")
    monkeypatch.setattr(collect, "COMMAND_TIMEOUT_SECONDS", 1)
    assert collect.main(world.args(), proc=world.proc) == 3


@pytest.mark.parametrize("raw", ["null", "[]", "{}", "7", '"x"', "[null]", "[[]]", "", "\x00"])
@pytest.mark.parametrize(
    "name", ["meta.json", "prs.json", "containers.json", "in_use.json", "tasks.json", "clock.json", "heads.txt"]
)
def test_an_odd_fact_never_leaves_a_folder_cold(farm, name, raw):
    farm.worktree()
    run = farm.facts(later=LATER)
    (farm.state / "facts" / run / name).write_text(raw)
    valid_and_empty = {("containers.json", "[]"), ("tasks.json", "{}")}
    # Accepted by classify, but collect never leaves them in a complete run (it stops, or says no_pull_requests).
    valid_and_empty |= {("prs.json", "[]"), ("prs.json", "{}"), ("containers.json", "{}")}
    # An uncaught error is exit 1 of rules.py, which classify turns into 3: no class file, so nothing is cold.
    command = [sys.executable, "-I", str(ROOT / "tools/yaarian-offload/classify"), *farm.args(run)]
    done = subprocess.run(command, capture_output=True, text=True)
    file = farm.state / "class" / f"{run}.json"
    if (name, raw) in valid_and_empty:
        assert done.returncode == 0
    elif file.exists():
        assert done.returncode == 2
        assert all("facts" in item["reasons"] for item in json.loads(file.read_text())["items"])
    else:
        assert done.returncode == 3, done.stderr


def test_one_broken_folder_does_not_stop_the_list_of_the_others(farm):
    farm.worktree()
    second = farm.worktree("t-002-x", "agent/T-002-x")
    git(second, "checkout", "-q", "--orphan", "fresh")
    run = farm.facts(later=LATER)
    assert rules.main(farm.args(run)) in (0, 2)


# --- running something, and changing something ----------------------------------------


def test_a_filter_from_the_git_configuration_is_not_run(farm):
    folder = farm.worktree()
    mark = farm.state / "class" / "made-by-the-filter"
    git(farm.repo, "config", "filter.x.clean", f"touch {mark}; cat")
    (folder / "code.txt").write_text("changed\n")
    (farm.repo / ".git/info/attributes").write_text("*.txt filter=x\n")
    run = farm.facts(later=LATER)
    subprocess.run([sys.executable, "-I", classify.__file__, *farm.args(run)], capture_output=True)
    assert not mark.exists()


def test_the_index_and_all_dates_stay_as_they_were(farm):
    folder = farm.worktree()
    index = farm.repo / ".git/worktrees/t-001-x/index"
    (folder / "code.txt").write_text("made up\n")  # same content, new date: a refresh would write the index
    before = (index.read_bytes(), index.stat().st_mtime_ns, os.stat(folder).st_ctime_ns, snapshot(farm.base / "repo"))
    run = farm.facts(later=LATER)
    done = subprocess.run([sys.executable, "-I", classify.__file__, *farm.args(run)], capture_output=True)
    assert done.returncode == 0
    after = (index.read_bytes(), index.stat().st_mtime_ns, os.stat(folder).st_ctime_ns, snapshot(farm.base / "repo"))
    assert after == before


def test_other_paths_of_a_container_and_its_secrets_are_not_written(world):
    line = f'{CONTAINER} [{{"Source": "/etc/secret-place", "Name": "pw"}}] "/home/else/where"\n'
    world.answer("docker ps", answer(CONTAINER + "\n"))
    world.answer("docker inspect", answer(line))
    assert collect.main(world.args(), proc=world.proc) == 0
    text = "".join(path.read_text() for path in world.runs()[0].iterdir())
    assert "secret-place" not in text and "else" not in text


# --- names -------------------------------------------------------------------------------


def test_odd_names(farm):
    folder = farm.worktree()
    data = os.fsencode(folder) + b"/data"
    os.mkdir(data)
    open(data + b"/a\nb\xff.PeM", "x").close()
    assert verdict(farm)[1] == ["protected"]


def test_an_odd_untracked_name_is_changed(farm):
    folder = farm.worktree()
    open(os.fsencode(folder) + b"/R \n!! \xff", "x").close()
    assert verdict(farm)[1] == ["changed"]


# --- design test 19 -----------------------------------------------------------------------


@pytest.mark.parametrize(
    "source",
    [
        "open(path, 'r+b').write(b'')",
        "import os\nos.open(path, os.O_WRONLY)",
        "import os\nos.link(a, b); os.symlink(a, b)",
        "import subprocess\nsubprocess.run('rm -rf x'.split())",
        "import subprocess\nsubprocess.run(['find', p, '-delete'])",
        "import subprocess\nsubprocess.run(['git', 'restore', '.'])",
        "import subprocess\nsubprocess.run(['git', 'gc', '--prune=now'])",
        "import subprocess\nsubprocess.run(['git', 'stash'])",
        "import subprocess\nsubprocess.run(['python3', '-c', code])",
        "import asyncio\nasyncio.create_subprocess_shell(line)",
        "vars(os)['re' 'move'](p)",
        "from operator import methodcaller\nmethodcaller('unlink')(p)",
        "p.replace(target=q)",
        "import tempfile\ntempfile.TemporaryDirectory(dir=p)",
    ],
)
def test_19_finds(source):
    assert violations(source)


def test_19_reads_a_shell_file_too(tmp_path, monkeypatch):
    import test_offload_no_delete as scan

    (tmp_path / "helper").write_text("#!/bin/sh\nrm -rf \"$1\"\n")
    monkeypatch.setattr(scan, "TOOL", tmp_path)
    assert list(scan.program_files())


_ = (ctypes, pull)
