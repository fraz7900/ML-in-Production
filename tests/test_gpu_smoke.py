"""GPU wiring smoke test (T-003): the device is visible, a matmul and a tiny train step match the CPU.

Needs the optional `gpu` dependency group (`uv run --group gpu ...`) and a CUDA device; skipped cleanly
otherwise. Run it only via `shipctl gpu` (Colab) or, for the local RTX 5070, with
`uv run --group gpu python3 -m pytest -m gpu tests/test_gpu_smoke.py -rP`.

The minimum compute capability defaults to the local Blackwell card (12.0); set
GPU_SMOKE_MIN_CAPABILITY (for example "7.0") to run the same file on a smaller Colab GPU.
"""

import copy
import os
import time

import pytest

# The clock starts before torch is imported and before the first CUDA call (is_available below), so the
# 30 s budget covers CUDA initialisation too.
_STARTED_AT = time.perf_counter()

torch = pytest.importorskip("torch", reason="optional 'gpu' dependency group not installed")

pytestmark = [
    pytest.mark.gpu,
    pytest.mark.skipif(not torch.cuda.is_available(), reason="no CUDA device visible"),
]

MATMUL_SIZE = 1024
MATMUL_ATOL = 1e-3
MATMUL_RTOL = 1e-3
TRAIN_STEPS = 10
TRAIN_LOSS_TOLERANCE = 1e-3
PEAK_MEMORY_LIMIT_BYTES = 1_000_000_000  # 1 GB, decimal, as written in the spec
TOTAL_TIME_LIMIT_SECONDS = 30.0
SEED = 0


def _min_capability() -> tuple[int, int]:
    major, _, minor = os.environ.get("GPU_SMOKE_MIN_CAPABILITY", "12.0").partition(".")
    return int(major), int(minor or 0)


@pytest.fixture(scope="module", autouse=True)
def _reset_peak_memory_once() -> None:
    """Reset the CUDA peak counter once, before any GPU workload, so the final check covers every test."""
    torch.cuda.reset_peak_memory_stats()


def _assert_time_budget() -> None:
    elapsed = time.perf_counter() - _STARTED_AT
    print(f"\nelapsed since import and first CUDA call: {elapsed:.2f} s")
    assert elapsed < TOTAL_TIME_LIMIT_SECONDS


def _assert_memory_budget() -> None:
    peak_bytes = torch.cuda.max_memory_allocated()
    print(f"\npeak GPU memory since the start of the module: {peak_bytes / 1024**2:.1f} MiB")
    assert peak_bytes < PEAK_MEMORY_LIMIT_BYTES


def test_device_and_capability() -> None:
    capability = torch.cuda.get_device_capability(0)
    name = torch.cuda.get_device_name(0)
    print(f"\ndevice: {name}; capability: {capability}; torch {torch.__version__}; cuda {torch.version.cuda}")
    assert capability >= _min_capability()
    _assert_time_budget()


def test_matmul_matches_cpu() -> None:
    generator = torch.Generator().manual_seed(SEED)
    a = torch.randn(MATMUL_SIZE, MATMUL_SIZE, generator=generator, dtype=torch.float32)
    b = torch.randn(MATMUL_SIZE, MATMUL_SIZE, generator=generator, dtype=torch.float32)
    cpu_result = a @ b
    gpu_result = (a.cuda() @ b.cuda()).cpu()
    max_error = (gpu_result - cpu_result).abs().max().item()
    print(f"\nmatmul {MATMUL_SIZE}x{MATMUL_SIZE} float32: max abs error vs CPU = {max_error:.3e}")
    assert torch.allclose(gpu_result, cpu_result, atol=MATMUL_ATOL, rtol=MATMUL_RTOL)
    _assert_memory_budget()
    _assert_time_budget()


def _train(model: "torch.nn.Module", data: "torch.Tensor", target: "torch.Tensor") -> list[float]:
    optimizer = torch.optim.SGD(model.parameters(), lr=0.05)
    losses: list[float] = []
    for _ in range(TRAIN_STEPS):
        optimizer.zero_grad()
        loss = torch.nn.functional.mse_loss(model(data), target)
        loss.backward()
        optimizer.step()
        losses.append(loss.item())
    return losses


def test_tiny_train_step_matches_cpu_and_fits_in_memory() -> None:
    torch.manual_seed(SEED)
    cpu_model = torch.nn.Sequential(torch.nn.Linear(16, 32), torch.nn.ReLU(), torch.nn.Linear(32, 1))
    gpu_model = copy.deepcopy(cpu_model).cuda()
    generator = torch.Generator().manual_seed(SEED)
    data = torch.randn(256, 16, generator=generator)
    target = torch.randn(256, 1, generator=generator)

    gpu_losses = _train(gpu_model, data.cuda(), target.cuda())
    cpu_losses = _train(cpu_model, data, target)

    loss_gap = abs(gpu_losses[-1] - cpu_losses[-1])
    print(
        f"\ntrain: loss {gpu_losses[0]:.4f} -> {gpu_losses[-1]:.4f} (GPU), "
        f"{cpu_losses[0]:.4f} -> {cpu_losses[-1]:.4f} (CPU); final-loss gap {loss_gap:.2e}"
    )
    assert gpu_losses[-1] < gpu_losses[0]
    assert loss_gap < TRAIN_LOSS_TOLERANCE
    _assert_memory_budget()
    _assert_time_budget()


def test_total_time_under_limit() -> None:
    _assert_time_budget()
