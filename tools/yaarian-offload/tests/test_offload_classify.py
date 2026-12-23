"""`classify`: the codes that come from git, the pull requests, the task log and the facts themselves."""

import shutil
import subprocess
import sys
from datetime import UTC, datetime, timedelta

import pytest
from offload_farm import Farm, git, moment, rules
from offload_stubs import load, pull

classify = load("classify")


@pytest.fixture
def farm(tmp_path):
    return Farm(tmp_path)


def accepted(days, event="accept"):
    """A task log entry that is `days` old when seen from the Google date of the facts (3 days from now)."""
    return {"T-001": {"event": event, "ts": moment(datetime.now(UTC) + timedelta(days=3 - days))}}


def test_a_finished_pushed_quiet_worktree_is_cold_without_a_reason(farm):
    folder = farm.worktree()
    code, items, written = farm.judge()
    item = items["t-001-x"]
    assert code == 0
    assert (item["class"], item["reasons"], item["detail"], item["detail_left_out"]) == ("cold", [], {}, {})
    assert (item["branch"], item["task"], item["prs"]) == ("agent/T-001-x", "T-001", [1])
    assert item["head"] == git(folder, "rev-parse", "HEAD") and item["last_use"].endswith("Z")
    assert (written["format"], written["unreadable"], len(written["tool_sha256"])) == (1, 4, 64)


def _edit(farm, folder):
    (folder / "code.txt").write_text("changed\n")


def _new_file(farm, folder):
    (folder / "new.txt").write_text("new")


def _assume_unchanged(farm, folder):
    git(folder, "update-index", "--assume-unchanged", "code.txt")


def _skip_worktree(farm, folder):
    git(folder, "update-index", "--skip-worktree", "code.txt")


def _unpushed(farm, folder):
    farm.commit(folder, "later.txt")


def _deleted_on_github(farm, folder):
    del farm.heads["agent/T-001-x"]


def _amended(farm, folder):
    git(folder, "commit", "-q", "--amend", "-m", "other words")


def _only_in_the_log(farm, folder):
    before = git(folder, "rev-parse", "HEAD")
    farm.commit(folder, "dropped.txt")
    git(folder, "reset", "-q", "--hard", before)


def _worktree_ref(farm, folder):
    tree = git(folder, "rev-parse", "HEAD^{tree}")
    git(folder, "update-ref", "refs/worktree/kept", git(folder, "commit-tree", tree, "-m", "kept here only"))


def _open_on_the_branch(farm, folder):
    farm.prs.append(pull(9, "OPEN", "agent/T-001-x", farm.heads["main"]))


def _open_for_the_task(farm, folder):
    farm.prs.append(pull(9, "OPEN", "agent/T-001-other", farm.heads["main"]))


def _head_inside_an_open_one(farm, folder):
    other = farm.base / "other"
    git(farm.repo, "worktree", "add", "-q", "-b", "stack", str(other), "agent/T-001-x")
    farm.heads["stack"] = farm.commit(other, "on-top.txt")
    farm.prs.append(pull(9, "OPEN", "stack", farm.heads["stack"]))


@pytest.mark.parametrize(
    "spoil, code",
    [
        (_edit, "changed"),
        (_new_file, "changed"),
        (_assume_unchanged, "hidden"),
        (_skip_worktree, "hidden"),
        (_unpushed, "unpublished"),
        (_deleted_on_github, "unpublished"),
        (_amended, "unpublished"),
        (_only_in_the_log, "unpublished"),
        (_worktree_ref, "unpublished"),
        (_open_on_the_branch, "open_pr"),
        (_open_for_the_task, "open_pr"),
        (_head_inside_an_open_one, "open_pr"),
    ],
)
def test_one_change_gives_one_reason(farm, spoil, code):
    folder = farm.worktree()
    spoil(farm, folder)
    item = farm.judge()[1]["t-001-x"]
    # A new commit that is not in the merged pull request is unfinished work as well (F-T-046-104).
    also = ["not_finished"] if spoil in (_unpushed, _amended) else []
    assert (item["class"], item["reasons"]) == ("hot", [*also, code])


def test_an_open_pull_request_of_the_branch_counts_without_a_task_number_in_it(farm):
    farm.worktree("t-001-x", "spike")
    farm.prs.append(pull(9, "OPEN", "spike", farm.heads["main"]))
    assert farm.reasons() == ["open_pr", "task_mismatch"]


def test_two_reasons_are_both_shown(farm):
    folder = farm.worktree()
    _unpushed(farm, folder)
    _edit(farm, folder)
    item = farm.judge()[1]["t-001-x"]
    reasons = ["changed", "not_finished", "unpublished"]
    assert (item["reasons"], item["detail"]) == (reasons, {"changed": ["code.txt"]})


def test_no_name_from_inside_a_package_folder_is_written(farm):
    folder = farm.worktree()
    (folder / "web" / "venv").mkdir(parents=True)
    (folder / "web" / "venv" / "inner-name").write_text("x")
    written = farm.judge()[2]
    assert written["items"][0]["detail"] == {"changed": ["web/venv"], "packages": ["web/venv"]}
    assert "inner-name" not in str(written)


@pytest.mark.parametrize(
    "name, branch, code",
    [
        ("scratch-x", "agent/T-001-x", "task_unknown"),
        ("t-019-x", "agent/T-046-y", "task_mismatch"),
        ("t-001-x", "spike", "task_mismatch"),
    ],
)
def test_the_folder_and_its_branch_must_name_one_task(farm, name, branch, code):
    farm.worktree(name, branch)
    assert farm.reasons(name) == [code]


@pytest.mark.parametrize(
    "tasks, reasons",
    [
        (None, ["not_finished"]),
        (accepted(6), ["not_finished"]),
        (accepted(8, "reject"), ["not_finished"]),
        (accepted(8), []),
    ],
)
def test_without_a_pull_request_the_task_must_be_accepted_for_seven_days(farm, tasks, reasons):
    farm.worktree(state=None)
    assert farm.reasons(tasks=tasks) == reasons


def test_another_merged_pull_request_of_the_task_does_not_finish_this_one(farm):
    farm.worktree(state=None)
    farm.prs.append(pull(9, "MERGED", "agent/T-001-other", farm.heads["main"]))
    assert farm.reasons() == ["not_finished"]


def test_a_detached_head_is_finished_by_the_pull_request_of_that_commit(farm):
    git(farm.worktree(), "checkout", "-q", "--detach")
    item = farm.judge()[1]["t-001-x"]
    assert (item["reasons"], item["branch"], item["prs"]) == ([], None, [1])


def test_fresh_work_and_a_missing_log_are_idle(farm):
    farm.worktree()
    assert farm.reasons(later=timedelta(hours=47)) == ["idle"]
    log = farm.repo / ".git" / "worktrees" / "t-001-x" / "logs" / "HEAD"
    log.rename(farm.base / "log.away")
    assert farm.reasons() == ["idle"]


def test_a_folder_git_does_not_know_is_never(farm):
    (farm.root / "t-001-copy").mkdir()
    item = farm.judge()[1]["t-001-copy"]
    assert (item["class"], item["reasons"]) == ("never", ["not_registered", "pointer"])


def test_a_pointer_that_does_not_point_back_is_refused(farm):
    first, second = farm.worktree(), farm.worktree("t-002-x", "agent/T-002-x")
    (second / ".git").write_text((first / ".git").read_text())
    item = farm.judge()[1]["t-002-x"]
    assert (item["class"], item["reasons"]) == ("never", ["pointer"])


def test_another_origin_refuses_every_item(farm):
    farm.worktree()
    git(farm.repo, "remote", "set-url", "origin", "https://github.com/someone/else.git")
    assert farm.reasons() == ["origin"]


def _incomplete(farm):
    return farm.facts(meta={"complete": False, "why_partial": ["no_main"]})


def _old(farm):
    return farm.facts(age=timedelta(minutes=31))


def _from_the_future(farm):
    return farm.facts(age=timedelta(minutes=-5))


def _other_paths(farm):
    return farm.facts(meta={"paths_sha256": "0" * 64})


def _other_tool(farm):
    return farm.facts(meta={"tool_sha256": "0" * 64})


def _no_main(farm):
    del farm.heads["main"]
    return farm.facts()


def _main_not_here(farm):
    farm.heads["main"] = "f" * 40
    return farm.facts()


def _open_head_not_here(farm):
    farm.prs.append(pull(9, "OPEN", "agent/T-009-z", "e" * 40))
    return farm.facts()


def _without(name):
    def spoil(farm):
        run = farm.facts()
        (farm.state / "facts" / run / name).rename(farm.base / name)
        return run

    return spoil


@pytest.mark.parametrize(
    "spoil",
    [
        _incomplete,
        _old,
        _from_the_future,
        _other_paths,
        _other_tool,
        _no_main,
        _main_not_here,
        _open_head_not_here,
    ]
    + [
        _without(name)
        for name in (
            "meta.json",
            "heads.txt",
            "prs.json",
            "containers.json",
            "in_use.json",
            "tasks.json",
            "clock.json",
        )
    ],
)
def test_partial_missing_or_old_facts_refuse_every_item(farm, spoil):
    farm.worktree()
    farm.worktree("t-002-x", "agent/T-002-x")
    code, items, _ = farm.judge(spoil(farm))
    assert code == 2
    assert [("facts" in item["reasons"], item["class"] != "cold") for item in items.values()] == [
        (True, True)
    ] * 2


def test_another_head_that_is_not_here_is_left_out(farm):
    farm.worktree()
    farm.heads["someone-elses"] = "d" * 40
    assert farm.reasons() == []


def test_a_blocked_git_stops_the_run(farm, monkeypatch):
    farm.worktree()
    run = farm.facts()
    (farm.base / "bin").mkdir()
    blocked = farm.base / "bin" / "git"
    blocked.write_text(
        f"#!{sys.executable} -I\nimport sys\nopen({str(farm.base / 'called')!r}, 'a').write('x')\n"
        "sys.exit('BLOCKED')\n"
    )
    blocked.chmod(0o755)
    monkeypatch.setenv("PATH", str(farm.base / "bin"))
    assert rules.main(farm.args(run)) == 3
    assert (farm.base / "called").read_text() == "x"
    assert not list((farm.state / "class").iterdir())


def test_the_same_run_is_never_written_twice(farm):
    run = farm.facts()
    assert rules.main(farm.args(run)) == 0
    assert rules.main(farm.args(run)) == 3


@pytest.mark.parametrize("run", ["", "../x", "20261224t100000"])
def test_a_wrong_run_gives_64(farm, run):
    with pytest.raises(SystemExit) as stopped:
        classify.main(farm.args(run))
    assert stopped.value.code == 64


def sandbox_or_skip(folder):
    if not shutil.which("bwrap"):
        pytest.skip("bwrap is not installed on this machine")
    if subprocess.run([*classify.sandbox(str(folder)), "true"], capture_output=True).returncode:
        pytest.skip("bwrap cannot make a sandbox on this machine (user namespaces are restricted)")
    return classify.sandbox(str(folder))


def test_in_the_sandbox_only_the_class_folder_can_be_written_and_there_is_no_network(farm):
    prefix = sandbox_or_skip(farm.state / "class")
    probe = (
        "import socket, sys\n"
        "open(sys.argv[1] + '/made', 'x').close()\n"
        "for target in sys.argv[2:]:\n"
        "    try:\n"
        "        open(target + '/made', 'x').close()\n"
        "    except OSError as error:\n"
        "        print(error.errno)\n"
        "print([name for _, name in socket.if_nameindex()])\n"
    )
    folders = [str(farm.state / "class"), str(farm.root), str(farm.repo), str(farm.state)]
    done = subprocess.run(
        [*prefix, sys.executable, "-I", "-c", probe, *folders], capture_output=True, text=True
    )
    assert done.stdout == "30\n30\n30\n['lo']\n", done.stderr


def test_the_program_runs_the_rules_in_the_sandbox(farm):
    sandbox_or_skip(farm.state / "class")
    farm.worktree()
    run = farm.facts()
    command = [sys.executable, "-I", classify.__file__, *farm.args(run)]
    done = subprocess.run(command, capture_output=True, text=True)
    assert done.returncode == 0, done.stderr
    assert done.stdout.strip() == str(farm.state / "class" / f"{run}.json")
    assert '"class": "cold"' in (farm.state / "class" / f"{run}.json").read_text()
