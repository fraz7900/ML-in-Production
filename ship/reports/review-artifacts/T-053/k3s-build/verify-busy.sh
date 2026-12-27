#!/usr/bin/env bash
set -euo pipefail
trap 'bash data/k3s/drop-db.sh > data/k3s/drop-db-final.log 2>&1' EXIT
node data/k3s/run-faults.mjs forgetWhenBusy > data/k3s/fault-busy.log 2>&1
bash data/k3s/test.sh src/staff/k3s-menu.test.ts > data/k3s/final-menu.log 2>&1
npm --prefix projects/yaarian run typecheck > data/k3s/final-typecheck.log 2>&1
npm --prefix projects/yaarian run lint > data/k3s/final-lint.log 2>&1
