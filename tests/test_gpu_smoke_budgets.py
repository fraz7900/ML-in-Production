"""Regression checks for the budgets in tests/test_gpu_smoke.py (F-T-003-2, F-T-003-3 and F-T-003-4).

They run the smoke test against a fake torch, so they need no GPU and run in CI. The first half calls the
smoke tests directly (round-1 reproductions F-T-003-2.py and F-T-003-3.py under
`ship/reports/review-artifacts/T-003/`). The second half runs real pytest with the real fixtures, in a
subprocess of this very file, against a fake CUDA with a fake clock and fake memory counters (round-2
reproduction `round2-smoke.py`). It pins the fixture scope, the exact 1 GB limit, the per-workload memory and
time assertions, the timer start before `import torch`, and the time budget in any test order.
"""

import importlib.abc
import importlib.machinery
import importlib.util
import inspect
import json
import subprocess
import sys
import time
from collections.abc import Callable
from pathlib import Path
from types import ModuleType
from typing import Any
from unittest.mock import MagicMock, patch

import pytest

SMOKE_PATH = Path(__file__).with_name("test_gpu_smoke.py")
FIRST_CUDA_CALL_SECONDS = 31.0
GPU_PEAK_LIMIT_BYTES = 1_000_000_000


def _load_smoke() -> ModuleType:
    spec = importlib.util.spec_from_file_location("gpu_smoke_under_test", SMOKE_PATH)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _fixture_args(smoke: ModuleType, test: Callable[..., None]) -> list[Any]:
    """Arguments for a smoke test: its timer fixture value if it still takes one, else none."""
    if not inspect.signature(test).parameters:
        return []
    return [next(smoke.started_at.__wrapped__())]


def _fake_torch_with_clock(first_cuda_call_seconds: float) -> tuple[ModuleType, Callable[[], float]]:
    clock = {"now": 0.0}

    def is_available() -> bool:
        clock["now"] += first_cuda_call_seconds
        return True

    fake_cuda = ModuleType("torch.cuda")
    setattr(fake_cuda, "is_available", is_available)  # noqa: B010
    fake_torch = ModuleType("torch")
    setattr(fake_torch, "cuda", fake_cuda)  # noqa: B010
    return fake_torch, lambda: clock["now"]


def _total_time_assertion_raises(first_cuda_call_seconds: float) -> bool:
    fake_torch, now = _fake_torch_with_clock(first_cuda_call_seconds)
    clock_offset = {"extra": 0.0}
    with (
        patch.dict(sys.modules, torch=fake_torch),
        patch.object(time, "perf_counter", lambda: now() + clock_offset["extra"]),
    ):
        smoke = _load_smoke()
        args = _fixture_args(smoke, smoke.test_total_time_under_limit)
        clock_offset["extra"] = 1.0  # one more second of work after the first CUDA call
        try:
            smoke.test_total_time_under_limit(*args)
        except AssertionError:
            return True
        return False


def test_time_budget_includes_the_first_cuda_call() -> None:
    """F-T-003-2: 31 s inside the first CUDA call plus 1 s of work is 32 s and must fail the 30 s limit."""
    assert _total_time_assertion_raises(FIRST_CUDA_CALL_SECONDS)


def test_time_budget_passes_when_everything_is_fast() -> None:
    assert not _total_time_assertion_raises(0.0)


def _peak_memory_assertion_raises(earlier_peak: int, training_peak: int) -> bool:
    """Feed synthetic CUDA counters through the smoke test's real training assertions."""
    fake_torch = MagicMock()
    fake_torch.cuda.is_available.return_value = True
    state = {"peak": earlier_peak}
    fake_torch.cuda.reset_peak_memory_stats.side_effect = lambda: state.update(peak=0)
    fake_torch.cuda.max_memory_allocated.side_effect = lambda: state["peak"]
    with patch.dict(sys.modules, torch=fake_torch):
        smoke = _load_smoke()

    def fake_train(*_: Any) -> list[float]:
        state["peak"] = max(state["peak"], training_peak)
        return [1.0, 0.9]

    setattr(smoke, "_train", fake_train)  # noqa: B010
    test = smoke.test_tiny_train_step_matches_cpu_and_fits_in_memory
    try:
        test(*_fixture_args(smoke, test))
    except AssertionError:
        return True
    return False


@pytest.mark.parametrize(
    ("earlier_peak", "training_peak"),
    [
        pytest.param(1_200_000_000, 32_000_000, id="earlier-allocation-over-1GB"),
        pytest.param(0, 1_010_000_000, id="training-peak-over-1GB"),
    ],
)
def test_peak_memory_budget_covers_the_whole_test(earlier_peak: int, training_peak: int) -> None:
    """F-T-003-3: a peak above 1 GB anywhere (before or during training) must fail the test."""
    assert _peak_memory_assertion_raises(earlier_peak, training_peak)


def test_peak_memory_budget_passes_below_the_limit() -> None:
    assert not _peak_memory_assertion_raises(500_000_000, GPU_PEAK_LIMIT_BYTES - 1)


# --- Real pytest runs against a fake CUDA (F-T-003-2 device-last, F-T-003-4) ---------------------

DRIVER_PREFIX = "DRIVER_RESULT "
DEVICE_TEST = "test_device_and_capability"
MATMUL_TEST = "test_matmul_matches_cpu"
TRAIN_TEST = "test_tiny_train_step_matches_cpu_and_fits_in_memory"
TOTAL_TEST = "test_total_time_under_limit"
ALL_TESTS_DEFAULT_ORDER = [DEVICE_TEST, MATMUL_TEST, TRAIN_TEST, TOTAL_TEST]
DEVICE_LAST_ORDER = [MATMUL_TEST, TRAIN_TEST, TOTAL_TEST, DEVICE_TEST]
SLOW_STEP_SECONDS = 31.0
LIMIT_BYTES = 1_000_000_000


def _drive(config: dict[str, Any]) -> None:
    """Run inside the subprocess: real pytest on the smoke module with fake CUDA, clock and memory."""
    clock = {"now": 0.0}
    peak = {"bytes": 0}
    events: list[str] = []
    torch = MagicMock()
    torch.__version__ = "fake"
    torch.version.cuda = "fake"
    torch.cuda.get_device_capability.return_value = (12, 0)
    torch.allclose.return_value = True
    chain = torch.randn.return_value.cuda.return_value.__matmul__.return_value.cpu.return_value
    chain.__sub__.return_value.abs.return_value.max.return_value.item.return_value = 0.0

    def is_available() -> bool:
        events.append("probe")
        return bool(config["cuda"])

    def get_device_name(*_: Any) -> str:
        clock["now"] += config["device_s"]
        events.append("device")
        return "fake gpu"

    def reset() -> None:
        events.append("reset")
        peak["bytes"] = 0

    def allocate(*_: Any, **__: Any) -> Any:
        clock["now"] += config["work_s"]
        peak["bytes"] = max(peak["bytes"], config["peak_bytes"])
        events.append("tensor")
        return torch.randn.return_value

    def read_peak() -> int:
        events.append("read")
        return int(peak["bytes"])

    torch.cuda.is_available.side_effect = is_available
    torch.cuda.get_device_name.side_effect = get_device_name
    torch.cuda.reset_peak_memory_stats.side_effect = reset
    torch.cuda.max_memory_allocated.side_effect = read_peak
    torch.randn.side_effect = allocate

    class FakeTorchImport(importlib.abc.MetaPathFinder, importlib.abc.Loader):
        """Importing torch costs `import_s` fake seconds, like a slow real import."""

        def find_spec(self, name: str, path: Any = None, target: Any = None) -> Any:
            return importlib.machinery.ModuleSpec(name, self) if name == "torch" else None

        def create_module(self, spec: Any) -> Any:
            return torch

        def exec_module(self, module: Any) -> None:
            clock["now"] += config["import_s"]
            events.append("import")

    class StubTrain:
        def pytest_collection_modifyitems(self, items: list[Any]) -> None:
            for item in items:
                setattr(item.module, "_train", lambda *_: [1.0, 0.9])  # noqa: B010

    sys.meta_path.insert(0, FakeTorchImport())
    time.perf_counter = lambda: clock["now"]  # type: ignore[assignment]
    node_ids = [f"{SMOKE_PATH}::{name}" for name in config["tests"]]
    exit_code = int(
        pytest.main(["-q", "--tb=short", "-p", "no:cacheprovider", *node_ids], plugins=[StubTrain()])
    )
    print(
        DRIVER_PREFIX + json.dumps({"exit": exit_code, "events": events, "clock": clock["now"]}), flush=True
    )


def _run_fake_cuda(**overrides: Any) -> dict[str, Any]:
    config: dict[str, Any] = {
        "cuda": True,
        "tests": ALL_TESTS_DEFAULT_ORDER,
        "import_s": 0.0,
        "device_s": 0.0,
        "work_s": 0.0,
        "peak_bytes": LIMIT_BYTES - 1,
    }
    config.update(overrides)
    done = subprocess.run(
        [sys.executable, str(Path(__file__)), json.dumps(config)],
        cwd=SMOKE_PATH.parent,
        capture_output=True,
        text=True,
        timeout=120,
    )
    lines = [line for line in done.stdout.splitlines() if line.startswith(DRIVER_PREFIX)]
    assert lines, f"driver gave no result\nstdout:\n{done.stdout}\nstderr:\n{done.stderr}"
    result: dict[str, Any] = json.loads(lines[-1][len(DRIVER_PREFIX) :])
    result["output"] = done.stdout
    return result


def _expect(result: dict[str, Any], exit_code: int) -> None:
    assert result["exit"] == exit_code, (
        f"events {result['events']}, clock {result['clock']}\n{result['output']}"
    )


@pytest.mark.parametrize("tests", [ALL_TESTS_DEFAULT_ORDER, DEVICE_LAST_ORDER, [DEVICE_TEST]], ids=str)
def test_slow_device_probe_fails_the_run_in_any_order(tests: list[str]) -> None:
    """F-T-003-2 (round 2): 31 s inside get_device_name fails the run, even with the device test last."""
    _expect(_run_fake_cuda(tests=tests, device_s=SLOW_STEP_SECONDS), 1)


@pytest.mark.parametrize("tests", [ALL_TESTS_DEFAULT_ORDER, DEVICE_LAST_ORDER], ids=str)
def test_fast_fake_cuda_passes_in_any_order(tests: list[str]) -> None:
    result = _run_fake_cuda(tests=tests)
    _expect(result, 0)
    assert result["events"].count("reset") == 1


def test_without_cuda_everything_is_skipped_after_one_probe() -> None:
    result = _run_fake_cuda(cuda=False)
    _expect(result, 0)
    assert result["events"] == ["import", "probe"]


def test_peak_counter_is_reset_once_before_the_first_workload() -> None:
    """F-T-003-4.1: one module-wide reset, before any GPU call (fails if the fixture becomes per-test)."""
    events = _run_fake_cuda()["events"]
    assert events.count("reset") == 1
    assert events.index("reset") < min(events.index(name) for name in ("device", "tensor"))


@pytest.mark.parametrize("workload", [MATMUL_TEST, TRAIN_TEST])
def test_a_peak_of_exactly_1gb_fails_each_workload(workload: str) -> None:
    """F-T-003-4.2 and 4.3: each workload checks the peak on its own, and equality with 1 GB fails."""
    _expect(_run_fake_cuda(tests=[workload], peak_bytes=LIMIT_BYTES), 1)
    _expect(_run_fake_cuda(tests=[workload], peak_bytes=LIMIT_BYTES - 1), 0)


@pytest.mark.parametrize("workload", [MATMUL_TEST, TRAIN_TEST])
def test_a_slow_workload_fails_on_its_own_time_check(workload: str) -> None:
    """F-T-003-4.3: each workload checks the 30 s budget itself, without relying on the final test."""
    _expect(_run_fake_cuda(tests=[workload], work_s=SLOW_STEP_SECONDS), 1)


@pytest.mark.parametrize("workload", [MATMUL_TEST, TRAIN_TEST])
def test_import_cost_counts_towards_the_time_budget(workload: str) -> None:
    """F-T-003-4.4: the clock starts before `import torch`, so a 31 s import fails the budget."""
    _expect(_run_fake_cuda(tests=[workload], import_s=SLOW_STEP_SECONDS), 1)


if __name__ == "__main__":
    _drive(json.loads(sys.argv[1]))
