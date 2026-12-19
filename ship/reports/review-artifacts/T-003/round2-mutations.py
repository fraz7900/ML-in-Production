"""Use a fresh gitignored scratch directory with subfolders head and base.
Extract git archive 7fcf2f6 into head, git archive dcccc70 tests/test_gpu_smoke.py into base,
and git archive 30eeb32 tests/test_gpu_smoke_budgets.py into base. From scratch run
head/.venv/bin/python3 /path/to/round2-mutations.py after frozen default sync.
"""
from pathlib import Path
import sys,subprocess
source=Path("head/tests/test_gpu_smoke.py").read_text()
budget=Path("head/tests/test_gpu_smoke_budgets.py").read_text()
assert budget==Path("base/tests/test_gpu_smoke_budgets.py").read_text()
def run(folder):
    result=subprocess.run([sys.executable,"-m","pytest","-q","--tb=no","test_gpu_smoke_budgets.py"],cwd=folder,capture_output=True,text=True)
    print(folder, "exit",result.returncode,result.stdout.strip(),result.stderr,flush=True)
    assert result.returncode in (0,1)
run("base/tests")
run("head/tests")
for label,old,new in [
    ("no-time","assert elapsed < TOTAL_TIME_LIMIT_SECONDS","pass"),
    ("always-time","assert elapsed < TOTAL_TIME_LIMIT_SECONDS","assert False"),
    ("no-peak","assert peak_bytes < PEAK_MEMORY_LIMIT_BYTES","pass"),
    ("always-peak","assert peak_bytes < PEAK_MEMORY_LIMIT_BYTES","assert False"),
    ("GiB","1_000_000_000","1024**3"),
    ("late-reset","    gpu_losses =","    torch.cuda.reset_peak_memory_stats()\n    gpu_losses ="),
    ("function-reset",'scope="module"','scope="function"'),
    ("allow-equal","assert peak_bytes < PEAK_MEMORY_LIMIT_BYTES","assert peak_bytes <= PEAK_MEMORY_LIMIT_BYTES"),
    ("no-matmul-peak","    _assert_memory_budget()\n    _assert_time_budget()\n\n\ndef _train","    _assert_time_budget()\n\n\ndef _train"),
    ("no-workload-timers","    _assert_memory_budget()\n    _assert_time_budget()","    _assert_memory_budget()"),
    ("late-import-clock","_STARTED_AT = time.perf_counter()\n\ntorch = pytest.importorskip(\"torch\", reason=\"optional 'gpu' dependency group not installed\")",'torch = pytest.importorskip("torch")\n_STARTED_AT = time.perf_counter()')
]:
    assert old in source
    p=Path(label)
    p.mkdir()
    (p/"test_gpu_smoke_budgets.py").write_text(budget)
    (p/"test_gpu_smoke.py").write_text(source.replace(old,new))
    run(p)
