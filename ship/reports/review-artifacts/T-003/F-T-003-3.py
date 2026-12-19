"""From PR root run python3 /path/to/F-T-003-3.py with pytest available.
Feed synthetic CUDA memory counters through the actual training assertions.
"""
import importlib.util
import sys
from unittest.mock import MagicMock, patch

torch = MagicMock()
torch.cuda.is_available.return_value = True
spec = importlib.util.spec_from_file_location("smoke", "tests/test_gpu_smoke.py")
smoke = importlib.util.module_from_spec(spec)
with patch.dict(sys.modules, torch=torch):
    spec.loader.exec_module(smoke)

failures = []
for earlier, training in [(1_200_000_000, 32_000_000), (0, 1_010_000_000)]:
    peak = earlier

    def reset():
        global peak
        peak = 0

    def train(*args):
        global peak
        peak = max(peak, training)
        return [1.0, 0.9]

    torch.cuda.reset_peak_memory_stats.side_effect = reset
    torch.cuda.max_memory_allocated.side_effect = lambda: peak
    smoke._train = train
    try:
        smoke.test_tiny_train_step_matches_cpu_and_fits_in_memory(0.0)
    except AssertionError:
        continue
    failures.append((earlier, training))
assert not failures, f"accepted (earlier peak, training peak) in bytes: {failures}"
