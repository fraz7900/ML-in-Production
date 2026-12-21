#!/usr/bin/env bash
set -euo pipefail

cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."

echo '==> uv lock --check'
uv lock --check

# The optional `gpu` group (PyTorch + CUDA, ~3 GB) is never installed here or in CI: GPU tests run via shipctl gpu.
echo '==> uv sync --locked --all-groups --no-group gpu'
uv sync --locked --all-groups --no-group gpu

echo '==> uv run ruff check .'
uv run ruff check .

echo '==> uv run ruff format --check .'
uv run ruff format --check .

echo '==> uv run pre-commit run --all-files'
uv run pre-commit run --all-files

echo '==> uv run mypy'
uv run mypy

echo '==> uv run python scripts/check_ship.py'
uv run python scripts/check_ship.py

# scripts/ is excluded from the repository-wide pytest discovery.
echo '==> uv run pytest scripts/test_restack_verify.py'
uv run pytest scripts/test_restack_verify.py

echo '==> uv run pytest -m "not gpu and not slow" --cov --cov-report=term-missing'
pytest_status=0
uv run pytest -m "not gpu and not slow" --cov --cov-report=term-missing || pytest_status=$?
if [[ "$pytest_status" -eq 1 ]]; then
    # pytest-cov can turn an empty collection into a coverage failure.
    collect_status=0
    uv run pytest -m "not gpu and not slow" --collect-only --no-cov -q >/dev/null || collect_status=$?
    if [[ "$collect_status" -eq 5 ]]; then
        pytest_status=$collect_status
    fi
fi
if [[ "$pytest_status" -eq 5 ]]; then
    echo 'No tests collected for CI (pytest exit code 5).' >&2
fi
exit "$pytest_status"
