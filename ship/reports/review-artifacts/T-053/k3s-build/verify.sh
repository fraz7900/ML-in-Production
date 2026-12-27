#!/usr/bin/env bash
set -euo pipefail
trap 'bash data/k3s/drop-db.sh > data/k3s/drop-db.log 2>&1' EXIT
node data/k3s/run-faults.mjs narrowDuringConfirmation > data/k3s/fault-width.log 2>&1
bash data/k3s/test.sh src/staff src/lock-sites > data/k3s/staff-and-locks.log 2>&1
npm --prefix projects/yaarian run typecheck > data/k3s/typecheck.log 2>&1
npm --prefix projects/yaarian run lint > data/k3s/lint.log 2>&1
