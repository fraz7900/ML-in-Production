"""From an archived PR root with default pytest, run python3 /path/to/round2-smoke.py slow-device.
Expected pytest exit 1 on slow-device (31s) or exact-limit (1 GB). Also run normal, reversed and no-cuda.
All workloads synthetic. Exercises real pytest fixture dispatch and assertions.
"""
import sys
import time
from unittest.mock import MagicMock, patch
import pytest

mode = sys.argv[1]
events = []
clock = 0.0
peak = 0
torch = MagicMock()
torch.__version__ = "fake"
torch.version.cuda = "fake"
torch.cuda.get_device_capability.return_value = (12, 0)
torch.allclose.return_value = True
torch.randn.return_value.cuda.return_value.__matmul__.return_value.cpu.return_value.__sub__.return_value.abs.return_value.max.return_value.item.return_value = 0.0

def probe():
    events.append("probe")
    return mode != "no-cuda"

def name(*args):
    global clock
    if mode == "slow-device":
        clock += 31.0
    events.append(f"device@{clock}")
    return "synthetic"

def reset():
    global peak
    events.append("reset")
    peak = 0

def allocate(*args, **kwargs):
    global peak
    events.append("tensor")
    peak = max(peak, 1_000_000_000 if mode == "exact-limit" else 999_999_999)
    return torch.randn.return_value

def read_peak():
    events.append(f"read {peak}")
    return peak

torch.cuda.is_available.side_effect = probe
torch.cuda.get_device_name.side_effect = name
torch.cuda.reset_peak_memory_stats.side_effect = reset
torch.cuda.max_memory_allocated.side_effect = read_peak
torch.randn.side_effect = allocate

class StubTrain:
    def pytest_collection_modifyitems(self, items):
        for item in items:
            item.module._train = lambda *args: [1.0, 0.9]

names = ["test_matmul_matches_cpu", "test_tiny_train_step_matches_cpu_and_fits_in_memory",
         "test_total_time_under_limit", "test_device_and_capability"]
if mode == "reversed":
    names.reverse()
with patch.dict(sys.modules, torch=torch), patch.object(time, "perf_counter", lambda: clock):
    result = pytest.main(["-q", "-s", "--tb=short"] +
                         ["tests/test_gpu_smoke.py::" + n for n in names], plugins=[StubTrain()])
print(mode, events, "elapsed", clock, "pytest exit", int(result), flush=True)
if mode == "no-cuda":
    assert events == ["probe"] and result == 0
else:
    assert events[:2] == ["probe", "reset"] and events.count("reset") == 1
    assert sum(e.startswith("read ") for e in events) == 2
    assert result == (1 if mode in ("slow-device", "exact-limit") else 0), mode
