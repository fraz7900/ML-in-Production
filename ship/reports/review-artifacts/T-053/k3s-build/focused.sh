#!/usr/bin/env bash
set -euo pipefail
bash data/k3s/test.sh src/staff/k3s-menu.test.ts > data/k3s/focused.log 2>&1
node data/k3s/run-faults.mjs > data/k3s/faults.log 2>&1
