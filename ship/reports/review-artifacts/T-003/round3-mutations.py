"""Run in fresh scratch with head/ archived from 9acc6f6, base/ from 55ce726
(both need tests/ and pyproject.toml). Use head/.venv/bin/python3 after uv sync --frozen.
Adapted from round2-mutations.py. Same eleven replacements. Keep strict pytest
configuration, verify expected red/green controls, and require actual failed tests.
"""
from pathlib import Path
import sys,subprocess
source=Path("head/tests/test_gpu_smoke.py").read_text()
budget=Path("head/tests/test_gpu_smoke_budgets.py").read_text()
assert budget==Path("base/tests/test_gpu_smoke_budgets.py").read_text()
def run(folder):
    result=subprocess.run([sys.executable,"-m","pytest","-q","--tb=short","test_gpu_smoke_budgets.py"],cwd=folder,capture_output=True,text=True)
    print(folder, "exit",result.returncode,result.stdout.strip(),result.stderr,flush=True)
    failed = [line for line in result.stdout.splitlines() if line.startswith("FAILED ")]
    if folder=="head/tests":
        assert result.returncode==0 and "18 passed" in result.stdout
    else:
        assert result.returncode==1 and failed and "ERROR " not in result.stdout
        if folder=="base/tests":
            assert len(failed)==2 and all("test_slow_device_probe" in f for f in failed) and "16 passed" in result.stdout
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
    (p/"pyproject.toml").write_bytes(Path("head/pyproject.toml").read_bytes())
    (p/"test_gpu_smoke_budgets.py").write_text(budget)
    (p/"test_gpu_smoke.py").write_text(source.replace(old,new))
    run(p)
