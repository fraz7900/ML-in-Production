"""Guards that could be taken out with every test still green (F-T-046-110). One short test for each."""

import json
import os
import subprocess
from datetime import datetime

import pytest
from offload_farm import Farm, git, rules
from offload_stubs import World, answer, load, pull

classify = load("classify")
collect = load("collect")


@pytest.fixture
def farm(tmp_path):
    farm = Farm(tmp_path)
    (farm.state / "hold.txt").write_text("")
    return farm


@pytest.fixture
def world(tmp_path, monkeypatch):
    return World(tmp_path, monkeypatch)


def spy_on_starts(monkeypatch):
    seen, real = [], subprocess.run

    def spy(argv, **more):
        seen.append((argv, more))
        return real(argv, **more)

    monkeypatch.setattr(subprocess, "run", spy)
    return seen


def test_every_git_call_has_its_settings_its_own_environment_and_a_time_limit(farm, monkeypatch):
    farm.worktree()
    run = farm.facts()
    monkeypatch.setenv("GIT_DIR", "/nowhere")  # would point git at another repository
    seen = spy_on_starts(monkeypatch)
    assert rules.main(farm.args(run)) == 0
    assert seen
    for argv, more in seen:
        line = " ".join(argv)
        for guard in ("--no-optional-locks", "core.fsmonitor=false", "core.hooksPath=/dev/null"):
            assert guard in line
        settings = {name: value for name, value in more["env"].items() if name.startswith("GIT_")}
        assert settings == {"GIT_CONFIG_GLOBAL": "/dev/null", "GIT_CONFIG_NOSYSTEM": "1"}
        assert more["timeout"] == rules.GIT_TIMEOUT_SECONDS == 600


def test_only_a_commit_counts_as_present(farm):
    blob = git(farm.repo, "rev-parse", "HEAD:code.txt")
    head = farm.heads["main"]
    assert rules.present(str(farm.repo), {blob, head, "1" * 40}) == {head}


def test_a_commit_in_the_log_that_the_local_copy_lacks_is_unpublished(farm):
    farm.worktree()
    log = farm.repo / ".git" / "worktrees" / "t-001-x" / "logs" / "HEAD"
    head = farm.heads["agent/T-001-x"]
    with log.open("a") as handle:
        handle.write(f"{'1' * 40} {head} a <a@b.invalid> 1000000000 +0000\tmade up\n")
    assert farm.reasons() == ["unpublished"]


def test_a_commit_that_only_a_bisect_ref_holds_is_unpublished(farm):
    folder = farm.worktree()
    tree = git(folder, "rev-parse", "HEAD^{tree}")
    git(folder, "update-ref", "refs/bisect/bad", git(folder, "commit-tree", tree, "-m", "bisect only"))
    assert farm.reasons() == ["unpublished"]


def test_an_unreadable_git_log_is_a_read_error(farm):
    farm.worktree()
    (farm.repo / ".git" / "worktrees" / "t-001-x" / "logs" / "HEAD").write_text("not a log line\n")
    assert "read_error" in farm.reasons()


def test_the_pointer_must_lead_into_this_repository(farm):
    folder = farm.worktree()
    assert rules.worktree_entry(str(folder), str(farm.repo))
    assert rules.worktree_entry(str(folder), str(farm.base / "another")) is None


def test_extra_attributes_on_the_folder_itself_are_seen(farm):
    os.setxattr(farm.worktree(), "user.note", b"x")
    assert farm.reasons() == ["xattr"]


def test_a_list_of_heads_that_is_cut_off_is_no_fact():
    with pytest.raises(ValueError):
        rules._heads(b"a" * 40 + b"\trefs/heads/main")


@pytest.mark.parametrize("code", [1, -9, 70])
def test_an_unknown_exit_code_of_the_rules_becomes_stopped(tmp_path, monkeypatch, code):
    monkeypatch.setattr(subprocess, "run", lambda argv, **more: subprocess.CompletedProcess(argv, code))
    assert classify.main(["--state", str(tmp_path), "--run", "20261224t100000z"]) == 3


def test_every_outside_command_of_collect_has_a_time_limit(world, monkeypatch):
    seen = spy_on_starts(monkeypatch)
    assert collect.main(world.args(), proc=world.proc) == 0
    assert seen and all(more["timeout"] == collect.COMMAND_TIMEOUT_SECONDS == 600 for _, more in seen)


def test_a_path_that_leads_into_the_root_over_a_link_counts(tmp_path):
    (tmp_path / "root" / "t-001-x").mkdir(parents=True)
    os.symlink(tmp_path / "root", tmp_path / "way")
    found = collect.under_root(str(tmp_path / "way" / "t-001-x"), str(tmp_path / "root"))
    assert found == str(tmp_path / "root" / "t-001-x")


def test_a_pull_request_in_an_unknown_state_stops_the_run(world):
    world.answer("gh", answer(json.dumps([pull(1, "DRAFTED")])))
    assert collect.main(world.args(), proc=world.proc) == 3


def test_a_run_folder_is_never_used_twice(world, monkeypatch):
    class Frozen(datetime):
        @classmethod
        def now(cls, tz=None):
            return datetime(2026, 12, 24, 10, 0, 0, tzinfo=tz)

    monkeypatch.setattr(collect, "datetime", Frozen)
    # Left empty by a run that broke off: no file in it could refuse the second use.
    left = world.state / "facts" / "20261224t100000z"
    left.mkdir(parents=True)
    assert collect.main(world.args(), proc=world.proc) == 3
    assert not list(left.iterdir())


def test_the_old_name_of_a_rename_is_not_taken_for_a_change(farm):
    git(farm.worktree(), "mv", "code.txt", "renamed.txt")
    assert farm.judge()[1]["t-001-x"]["detail"] == {"changed": ["renamed.txt"]}


def test_a_forbidden_setting_stops_the_run_also_when_no_folder_is_a_worktree(farm):
    (farm.root / "data").mkdir()
    git(farm.repo, "config", "filter.x.clean", "cat")
    assert rules.main(farm.args(farm.facts())) == 3
