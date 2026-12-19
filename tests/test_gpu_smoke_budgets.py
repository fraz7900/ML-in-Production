"""Regression checks for the budgets in tests/test_gpu_smoke.py (F-T-003-2 and F-T-003-3).

They load the smoke test against a fake torch, so they need no GPU and run in CI. Reproductions come from the
round-1 review (`ship/reports/review-artifacts/T-003/F-T-003-2.py` and `F-T-003-3.py`).
"""

import importlib.util
import inspect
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
