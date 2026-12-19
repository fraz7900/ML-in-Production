"""Run from scratch prepared as in round3-mutations.py. Use unchanged round2
fake CUDA, substitute only node order and clock value, inspect actual failures.
The original 'normal' order puts device last, unlike pytest's file order.
"""
import itertools
import subprocess
import sys
from pathlib import Path

smoke = Path(__file__).with_name("round2-smoke.py").read_text()
names = ["test_device_and_capability", "test_matmul_matches_cpu",
         "test_tiny_train_step_matches_cpu_and_fits_in_memory", "test_total_time_under_limit"]
def verify(folder, order, seconds):
    code = smoke[:smoke.index("names = [")] + f"names = {order!r}\n" + smoke[smoke.index("with patch.dict"):]
    code = code.replace("clock += 31.0", f"clock += {seconds}")
    # Inspect pytest exit and failing node names here, including the pre-fix false green.
    code = code[:code.index("    assert result ==")]
    code = code.replace("for e in events) == 2", "for e in events) == " + str(sum(n in order for n in names[1:3])))
    run = subprocess.run([sys.executable, "-c", code, "slow-device"], cwd=folder, text=True, capture_output=True)
    assert run.returncode == 0, (run.stdout, run.stderr)
    failed = [line.split("::")[1].split()[0] for line in run.stdout.splitlines() if line.startswith("FAILED ")]
    expected = list(order[order.index(names[0]) + int(folder == "base"):]) if seconds >= 30 else []
    print(folder, seconds, [names.index(n) for n in order], run.stdout.splitlines()[-1], failed, flush=True)
    assert failed == expected and run.stdout.strip().endswith(f"pytest exit {int(bool(expected))}"), run.stdout
    if failed:
        assert f"assert {seconds} < 30.0" in run.stdout, run.stdout
for order in (names, names[1:]+names[:1], names[:1]):
    verify("base", order, 31.0)
for order in itertools.permutations(names):
    verify("head", order, 31.0)
for seconds in (29.999, 30.0):
    verify("head", names[1:]+names[:1], seconds)
