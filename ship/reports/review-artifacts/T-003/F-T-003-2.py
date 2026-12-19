"""From the PR root, run python3 /path/to/F-T-003-2.py with pytest available.
Simulate 31 seconds spent inside the first CUDA call, no GPU or delay needed.
"""
import importlib.util
import sys
import time
from types import ModuleType
from unittest.mock import patch

import pytest

clock = 0.0
torch = ModuleType("torch")
torch.cuda = ModuleType("torch.cuda")


def available():
    global clock
    clock += 31.0
    return True


torch.cuda.is_available = available
spec = importlib.util.spec_from_file_location("smoke", "tests/test_gpu_smoke.py")
smoke = importlib.util.module_from_spec(spec)
with patch.dict(sys.modules, torch=torch), patch.object(time, "perf_counter", lambda: clock):
    spec.loader.exec_module(smoke)
    started = next(smoke.started_at.__wrapped__())
    clock += 1.0  # model one more second of work
    print(f"Elapsed since first CUDA call = {clock} seconds")
    with pytest.raises(AssertionError):
        smoke.test_total_time_under_limit(started)
