"""`collect`: what it runs, what it writes, when the facts are partial and when it stops."""

import json
import os
import subprocess
import sys
from datetime import timedelta

import pytest
from offload_stubs import CONTAINER, MAIN_SHA, TOOL, World, answer, google_head, load, pull, snapshot

collect = load("collect")
VANISHED = answer(code=1, err="Error: No such object: " + CONTAINER)


@pytest.fixture
def world(tmp_path, monkeypatch):
    return World(tmp_path, monkeypatch)


def run(world, **options):
    """Every run also proves that the made-up folders stay as they were."""
    before = snapshot(world.root), snapshot(world.repo)
    assert all(before)
    code = collect.main(world.args(), proc=world.proc, **options)
    assert (snapshot(world.root), snapshot(world.repo)) == before
    return code


def inspect_line(mounts, label=""):
    return f"{CONTAINER} {json.dumps([{'Source': source} for source in mounts])} {json.dumps(label)}\n"


def test_runs_exactly_the_commands_of_the_design_and_writes_the_facts(world, capsys):
    world.answer("docker ps", answer(CONTAINER + "\n"))
    world.answer("docker inspect", answer(inspect_line([])))

    assert run(world) == 0

    fields = "number,state,headRefName,headRefOid"
    repository = "fraz7900/ML-in-Production"
    fmt = '{{.Id}} {{json .Mounts}} {{json (index .Config.Labels "com.docker.compose.project.working_dir")}}'
    assert world.calls() == [
        ["git", "-C", str(world.repo), "ls-remote", "--heads", "origin"],
        ["gh", "pr", "list", "--repo", repository, "--state", "all", "--limit", "2000", "--json", fields],
        ["docker", "ps", "-aq", "--no-trunc"],
        ["docker", "inspect", "--format", fmt, CONTAINER],
        ["curl", "--silent", "--show-error", "--head", "--max-time", "20", "https://www.googleapis.com/"],
    ]
    (folder,) = world.runs()
    assert capsys.readouterr().out == folder.name + "\n"
    assert (folder / "heads.txt").read_text() == f"{MAIN_SHA}\trefs/heads/main\n"
    assert world.facts("prs.json") == [pull(1)]
    meta = world.facts("meta.json")
    assert (meta["complete"], meta["why_partial"], meta["format"], meta["run"]) == (True, [], 1, folder.name)
    assert len(meta["tool_sha256"]) == len(meta["paths_sha256"]) == 64
    assert [(c["name"], c["exit"], c["count"]) for c in meta["commands"]] == [
        ("git ls-remote", 0, 1),
        ("gh pr list", 0, 1),
        ("docker ps", 0, 1),
        ("docker inspect", 0, 1),
        ("curl", 0, 1),
    ]
    assert world.facts("clock.json")["google_date"].endswith("Z")


def test_no_containers_is_a_complete_answer_and_inspect_is_not_called(world):
    assert run(world) == 0
    assert world.facts("containers.json") == []
    assert [call for call in world.calls() if call[:2] == ["docker", "inspect"]] == []


def test_container_paths_below_the_root_and_mounts_above_it_are_written(world):
    inside, label = str(world.root / "t-001-x" / "data"), str(world.root / "t-002-y")
    above, outside = str(world.base), "/var/lib/docker/volumes/v/_data"
    world.answer("docker ps", answer(CONTAINER + "\n"))
    world.answer("docker inspect", answer(inspect_line([inside, above, outside], label)))

    assert run(world) == 0

    assert world.facts("containers.json") == [{"id": CONTAINER, "paths": sorted([inside, above, label])}]


def test_a_compose_folder_above_the_root_is_not_written(world):
    world.answer("docker ps", answer(CONTAINER + "\n"))
    world.answer("docker inspect", answer(inspect_line([], str(world.base))))
    assert run(world) == 0
    assert world.facts("containers.json") == [{"id": CONTAINER, "paths": []}]


def test_processes_give_working_folder_open_and_mapped_files_below_the_root(world):
    item = str(world.root / "t-001-x")
    odd = os.fsdecode(os.fsencode(item) + b"/bad\xff name")
    world.process(10, cwd=item + " (deleted)", files=[odd, "socket:[5]"], mapped=[item + "/lib\\012.so"])
    world.process(11, cwd="/", files=[str(world.base / "elsewhere")])

    assert run(world) == 0

    found = world.facts("in_use.json")
    assert found["paths"] == sorted([item, item + " (deleted)", odd, item + "/lib\n.so"])
    assert (found["unreadable"], found["own_unreadable"]) == (0, [])
    (folder,) = world.runs()
    assert (folder / "in_use.json").read_bytes().isascii()


@pytest.mark.parametrize("mine", [True, False])
def test_an_unreadable_process_is_listed_if_it_is_ours_and_counted_if_not(world, mine):
    folder = world.process(12, cwd=str(world.root))
    folder.chmod(0)
    try:
        assert run(world, own_uid=os.getuid() if mine else os.getuid() + 1) == 0
    finally:
        folder.chmod(0o755)
    found = world.facts("in_use.json")
    assert (found["unreadable"], found["own_unreadable"]) == ((0, [12]) if mine else (1, []))


def test_tasks_hold_the_newest_line_among_accept_reject_block_and_task_start(world):
    world.events(
        ("accept", "T-019", "2026-12-01T00:00:00+00:00"),
        ("reject", "T-019", "2026-12-02T00:00:00+00:00"),
        ("sync", "T-019", "2026-12-03T00:00:00+00:00"),
        ("accept", "T-020", "2026-12-04T00:00:00+00:00"),
    )
    assert run(world) == 0
    assert world.facts("tasks.json") == {
        "T-019": {"event": "reject", "ts": "2026-12-02T00:00:00+00:00"},
        "T-020": {"event": "accept", "ts": "2026-12-04T00:00:00+00:00"},
    }


def _skew(world):
    world.answer("curl", answer(google_head(timedelta(minutes=-6))))


def _no_date(world):
    world.answer("curl", answer("HTTP/2 404 \r\n\r\n"))


def _limit(world):
    world.answer("gh", answer(json.dumps([pull(number) for number in range(2000)])))


def _no_pulls(world):
    world.answer("gh", answer("[]"))


def _no_main(world):
    world.answer("git", answer(f"{MAIN_SHA}\trefs/heads/other\n"))


def _no_heads(world):
    world.answer("git", answer(""))


def _vanishes(world):
    world.answer("docker ps", answer(CONTAINER + "\n"))
    world.answer("docker inspect", VANISHED)


def _bad_events(world):
    (world.repo / "ship" / "events.jsonl").write_text('{"ts": "2026-12-0')


def _no_events(world):
    (world.repo / "ship" / "events.jsonl").rename(world.base / "moved.jsonl")


@pytest.mark.parametrize(
    "spoil, why",
    [
        (_skew, "clock_skew"),
        (_no_date, "no_google_date"),
        (_limit, "pr_limit"),
        (_no_pulls, "no_pull_requests"),
        (_no_main, "no_main"),
        (_no_heads, "no_main"),
        (_vanishes, "containers_vanished"),
        (_bad_events, "events_unreadable"),
        (_no_events, "events_unreadable"),
    ],
)
def test_partial_facts_are_marked_and_the_exit_code_is_2(world, spoil, why):
    spoil(world)
    assert run(world) == 2
    meta = world.facts("meta.json")
    assert (meta["complete"], meta["why_partial"]) == (False, [why])


def test_a_container_that_vanishes_once_is_asked_for_again(world):
    world.answer("docker ps", answer(CONTAINER + "\n"))
    world.answer("docker inspect", VANISHED, answer(inspect_line([])))
    assert run(world) == 0
    assert [call[1] for call in world.calls() if call[0] == "docker"] == ["ps", "inspect", "ps", "inspect"]


ORDER = ["git", "gh", "docker ps", "docker inspect", "curl"]


@pytest.mark.parametrize("failing", ORDER)
def test_a_blocked_command_stops_the_run_and_nothing_else_is_called(world, failing):
    world.answer("docker ps", answer(CONTAINER + "\n"))
    world.answer("docker inspect", answer(inspect_line([])))
    world.answer(failing, answer(code=1, err="BLOCKED"))

    assert run(world) == 3

    called = [" ".join(call[:2]) if call[0] == "docker" else call[0] for call in world.calls()]
    assert called == ORDER[: ORDER.index(failing) + 1]
    (folder,) = world.runs()
    assert not (folder / "meta.json").exists()


@pytest.mark.parametrize(
    "key, out",
    [
        ("git", f"{MAIN_SHA}\trefs/heads/ma"),
        ("git", "warning: nothing\n"),
        ("gh", ""),
        ("gh", '[{"number": 1, "sta'),
        ("gh", '[{"number": 1}]'),
        ("docker ps", "Cannot connect\n"),
        ("docker inspect", ""),
        ("docker inspect", CONTAINER + ' [{"Source": '),
    ],
)
def test_an_empty_or_half_answer_stops_the_run(world, key, out):
    world.answer("docker ps", answer(CONTAINER + "\n"))
    world.answer("docker inspect", answer(inspect_line([])))
    world.answer(key, answer(out))
    assert run(world) == 3
    assert not (world.runs()[0] / "meta.json").exists()


def test_a_missing_command_stops_the_run(world):
    (world.bin / "gh").rename(world.base / "gh.away")
    assert run(world) == 3


def test_a_second_write_to_the_same_name_fails(world):
    target = world.base / "once"
    collect.common.write_new(target, b"first")
    with pytest.raises(FileExistsError):
        collect.common.write_new(target, b"second")
    assert target.read_bytes() == b"first"


@pytest.mark.parametrize("arguments", [["--nonsense"], ["--paths", "/nowhere/paths.json"]])
def test_wrong_arguments_give_64(world, arguments):
    with pytest.raises(SystemExit) as stopped:
        sys.exit(collect.main([*world.args(), *arguments], proc=world.proc))
    assert stopped.value.code == 64
    assert world.calls() == []


@pytest.mark.parametrize("change", [{"format": 2}, {"root": "relative"}, {"keep": "t-001"}])
def test_a_wrong_path_file_gives_64(world, change):
    world.paths.write_text(json.dumps({**json.loads(world.paths.read_text()), **change}))
    assert run(world) == 64


def test_the_program_starts_with_python_isolated(world):
    command = [sys.executable, "-I", str(TOOL / "collect"), *world.args()]
    done = subprocess.run(command, capture_output=True, text=True, check=False)
    assert done.returncode == 0, done.stderr
    assert done.stdout.strip() == world.runs()[0].name


def test_the_path_file_of_the_repository_names_the_ten_review_folders():
    paths = json.loads((TOOL / "paths.json").read_text())
    assert paths["drive_folder_id"] is None
    assert len(set(paths["keep"])) == 10 and all(name.startswith("t-0") for name in paths["keep"])
