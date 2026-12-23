"""Fix pass 1: the holes a fresh reviewer showed in S1a (F-T-046-101 to 111). All on made-up folders."""

import json
import os
import subprocess
import sys
import time
from datetime import UTC, datetime, timedelta

import pytest
from offload_farm import GIT_ENV, Farm, git, rules
from offload_stubs import World, load

classify = load("classify")
collect = load("collect")
TRACES = (
    "rebase-merge rebase-apply sequencer MERGE_HEAD MERGE_AUTOSTASH CHERRY_PICK_HEAD REVERT_HEAD BISECT_LOG"
).split()


@pytest.fixture
def farm(tmp_path):
    farm = Farm(tmp_path)
    (farm.state / "hold.txt").write_text("")
    return farm


@pytest.fixture
def world(tmp_path, monkeypatch):
    return World(tmp_path, monkeypatch)


def verdict(farm, name="t-001-x", **facts):
    code, items, _ = farm.judge(**facts)
    assert code == 0
    return items[name]["class"], items[name]["reasons"], items[name]["detail"]


def rebase_stopped_at_edit(folder, *more):
    env = {**os.environ, **GIT_ENV, "GIT_SEQUENCE_EDITOR": "sed -i s/^pick/edit/"}
    command = ["git", "-C", str(folder), "rebase", "-i", *more, "HEAD~1"]
    subprocess.run(command, env=env, check=True, capture_output=True)


# 101: work parked by an unfinished git operation


@pytest.mark.parametrize("trace", TRACES)
def test_every_trace_of_an_unfinished_git_operation_is_refused(farm, trace):
    farm.worktree()
    target = farm.repo / ".git" / "worktrees" / "t-001-x" / trace
    target.mkdir() if trace in ("rebase-merge", "rebase-apply", "sequencer") else target.write_text("x\n")
    assert verdict(farm) == ("hot", ["in_progress"], {"in_progress": [trace]})


def test_uncommitted_work_in_the_autostash_of_a_stopped_rebase(farm):
    folder = farm.worktree()
    (folder / "code.txt").write_text("a day of work, never committed\n")
    rebase_stopped_at_edit(folder, "--autostash")
    assert git(folder, "status", "--porcelain") == ""  # nothing else shows it
    assert "in_progress" in verdict(farm)[1]


# 102: files on disk that `git status` does not name


def gitlink(farm):
    """A nested clone that was added by accident: the commit holds only a link (mode 160000)."""
    other = farm.base / "clone"
    other.mkdir()
    git(other, "init", "-q", "-b", "main")
    farm.commit(other, "a.txt")
    folder = farm.worktree()
    git(folder, "update-index", "--add", "--cacheinfo", f"160000,{git(other, 'rev-parse', 'HEAD')},inner")
    git(folder, "commit", "-q", "-m", "adds a nested clone by accident")
    farm.prs[0]["headRefOid"] = farm.heads["agent/T-001-x"] = git(folder, "rev-parse", "HEAD")
    (folder / "inner").mkdir(exist_ok=True)
    return folder


def test_a_gitlink_among_the_tracked_names_is_nested(farm):
    gitlink(farm)
    assert verdict(farm) == ("hot", ["nested"], {"nested": ["inner"]})


def test_new_files_inside_a_gitlink_folder_are_hidden(farm):
    folder = gitlink(farm)
    (folder / "inner" / "results.csv").write_text("only here\n")
    assert verdict(farm)[1:] == (
        ["hidden", "nested"],
        {"hidden": ["inner/results.csv"], "nested": ["inner"]},
    )


def test_a_file_that_only_ignorecase_hides_is_seen(farm):
    folder = farm.worktree()
    git(farm.repo, "config", "core.ignoreCase", "true")
    (folder / "Code.txt").write_text("only here\n")
    assert verdict(farm)[1] == ["changed"]


def test_every_file_that_git_does_not_name_is_hidden(farm, monkeypatch):
    """The cross-check itself, whatever the cause: here git status says nothing at all."""
    folder = farm.worktree()
    (folder / "extra.txt").write_text("only here\n")
    real = rules.git

    def silent(where, *args, **more):
        return (0, b"") if args[0] == "status" else real(where, *args, **more)

    monkeypatch.setattr(rules, "git", silent)
    assert verdict(farm)[1:] == (["hidden"], {"hidden": ["extra.txt"]})


# 103 and 108: the repository's own settings, and the sandbox


def test_a_replace_ref_cannot_make_an_unpushed_commit_look_pushed(farm):
    folder = farm.worktree()
    pushed = farm.heads["agent/T-001-x"]
    mine = farm.commit(folder, "later.txt")
    side = git(farm.repo, "commit-tree", f"{pushed}^{{tree}}", "-p", mine, "-m", "graft")
    git(farm.repo, "replace", pushed, side)
    assert "unpublished" in verdict(farm)[1]


def test_settings_that_trust_old_dates_are_overruled(farm):
    folder = farm.worktree()
    git(farm.repo, "config", "core.trustctime", "false")
    git(farm.repo, "config", "core.checkStat", "minimal")
    file = folder / "code.txt"
    os.utime(file, ns=(10**18, 10**18))
    git(folder, "update-index", "--refresh")
    time.sleep(1.1)  # git compares the change time of a file to the second
    file.write_text("mode up\n")
    os.utime(file, ns=(10**18, 10**18))
    assert verdict(farm)[1] == ["changed"]


@pytest.mark.parametrize("setting", ["core.worktree", "filter.strip.clean", "filter.strip.process"])
def test_a_setting_that_can_hide_work_or_run_a_program_stops_the_run(farm, setting, capsys):
    folder = farm.worktree()
    mark = farm.state / "class" / "made-by-a-filter"
    git(farm.repo, "config", "extensions.worktreeConfig", "true")
    value = str(farm.base) if setting == "core.worktree" else f"touch {mark}; cat"
    git(folder, "config", "--worktree", setting, value)
    (farm.repo / ".git/info/attributes").write_text("*.txt filter=strip\n")
    (folder / "code.txt").write_text("changed\n")
    run = farm.facts()
    assert rules.main(farm.args(run)) == 3
    assert setting in capsys.readouterr().err
    assert not mark.exists() and not (farm.state / "class" / f"{run}.json").exists()


def test_the_sandbox_has_its_own_processes_session_and_an_empty_tmp():
    command = classify.sandbox("/home/made/state/class", "/home/made/root")
    assert {"--unshare-pid", "--new-session", "--unshare-net"} <= set(command)
    assert " --proc /proc " in " ".join(command)
    assert " --tmpfs /tmp " in " ".join(command)


@pytest.mark.parametrize("needed", ["/tmp/made/root", "/tmp"])
def test_the_sandbox_keeps_tmp_when_something_it_needs_lies_there(needed):
    assert " --tmpfs /tmp " not in " ".join(classify.sandbox("/home/made/class", needed))


def test_the_whole_program_sees_an_autostash_through_the_sandbox(farm):
    folder = farm.worktree()
    (folder / "code.txt").write_text("a day of work\n")
    rebase_stopped_at_edit(folder, "--autostash")
    run = farm.facts()
    done = subprocess.run([sys.executable, "-I", classify.__file__, *farm.args(run)], capture_output=True)
    assert done.returncode == 0, done.stderr
    item = json.loads((farm.state / "class" / f"{run}.json").read_text())["items"][0]
    assert "in_progress" in item["reasons"]


# 104: a pull request found only by the branch name


def test_pushed_commits_after_the_merge_are_not_finished(farm):
    folder = farm.worktree()
    farm.heads["agent/T-001-x"] = farm.commit(folder, "second-half.txt")
    assert verdict(farm)[1] == ["not_finished"]


def test_a_head_behind_the_merged_pull_request_of_its_branch_is_finished(farm):
    folder = farm.worktree()
    ahead = farm.commit(folder, "more.txt")
    farm.heads["agent/T-001-x"] = ahead
    farm.prs[0]["headRefOid"] = ahead
    git(folder, "reset", "-q", "--hard", "HEAD~1")
    assert verdict(farm)[1] == []


# 105 to 107


def test_a_bare_repository_inside_is_nested(farm):
    folder = farm.worktree()
    bare = folder / "data" / "backup.git"
    bare.parent.mkdir()
    git(farm.repo, "clone", "-q", "--bare", "--no-hardlinks", str(farm.repo), str(bare))
    assert verdict(farm)[1:] == (["nested"], {"nested": ["data/backup.git"]})


def test_a_locked_worktree_is_held(farm):
    folder = farm.worktree()
    git(farm.repo, "worktree", "lock", "--reason", "do not remove", str(folder))
    assert verdict(farm)[1] == ["hold"]


def dated(folder, path, hours_old):
    """A file whose date lies `hours_old` before the made-up Google date, which is in 3 days."""
    target = folder / path
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text("fresh\n")
    then = (datetime.now(UTC) + timedelta(days=3, hours=-hours_old)).timestamp()
    os.utime(target, (then, then))


@pytest.mark.parametrize("path", ["data/result.csv", "dist/app.js"])
def test_a_fresh_untracked_or_ignored_file_is_a_sign_of_use(farm, path):
    dated(farm.worktree(), path, hours_old=1)
    found = farm.judge()[1]["t-001-x"]
    assert (found["reasons"], found["detail"]) == (["idle"], {"idle": [path]})
    newest = datetime.fromisoformat(found["last_use"])
    assert newest > datetime.now(UTC) + timedelta(days=2)


@pytest.mark.parametrize(
    "path,hours_old",
    [("data/old.csv", 49), ("data/__pycache__/x.pyc", 1), (".ruff_cache/0/x", 1), ("code.txt", 1)],
)
def test_old_files_tool_caches_and_tracked_files_are_no_sign_of_use(farm, path, hours_old):
    folder = farm.worktree()
    if path == "code.txt":
        then = (datetime.now(UTC) + timedelta(days=3, hours=-hours_old)).timestamp()
        os.utime(folder / path, (then, then))
    else:
        dated(folder, path, hours_old)
    (farm.repo / ".git" / "info" / "exclude").write_text("__pycache__/\n.ruff_cache/\n")
    assert verdict(farm)[1] == []


def test_a_fresh_file_in_a_package_folder_is_not_read(farm):
    dated(farm.worktree(), "node_modules/lib/index.js", hours_old=1)
    assert verdict(farm)[1] == ["packages"]


def test_a_branch_without_a_commit_refuses_its_folder_only(farm):
    farm.worktree()
    second = farm.worktree("t-002-x", "agent/T-002-x")
    git(second, "checkout", "-q", "--orphan", "fresh")
    items = farm.judge()[1]
    assert items["t-001-x"]["class"] == "cold"
    assert "unpublished" in items["t-002-x"]["reasons"]
    assert items["t-002-x"]["head"] is None


# 111: the output names every known limit, and our unreadable processes by their program


def test_every_known_limit_is_said_in_plain_words(farm):
    farm.worktree()
    warnings = " | ".join(farm.judge()[2]["warnings"])
    for words in ("volume", "folder above", "ordinary name", "date of a file"):
        assert words in warnings


def test_our_unreadable_processes_are_warned_about_by_name(farm):
    farm.worktree()
    run = farm.facts()
    target = farm.state / "facts" / run / "in_use.json"
    facts = json.loads(target.read_text())
    facts |= {"own_unreadable": [251, 275], "own_unreadable_names": ["systemd", "(sd-pam)"]}
    target.write_text(json.dumps(facts))
    warnings = farm.judge(run)[2]["warnings"]
    assert any(warning.endswith("systemd (251), (sd-pam) (275)") for warning in warnings)


def test_collect_writes_the_program_name_of_our_unreadable_process(world):
    folder = world.process(12, cwd=str(world.root))
    (folder / "comm").write_text("ssh-agent\n")
    (folder / "fd").chmod(0)
    try:
        assert collect.main(world.args(), proc=world.proc) == 0
    finally:
        (folder / "fd").chmod(0o755)
    found = world.facts("in_use.json")
    assert (found["own_unreadable"], found["own_unreadable_names"]) == ([12], ["ssh-agent"])
