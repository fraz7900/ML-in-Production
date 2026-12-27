#!/usr/bin/env bash
set -euo pipefail
bash data/k3s/drop-db.sh > data/k3s/drop-db-before-busy.log 2>&1
bash data/k3s/test.sh src/staff/k3s-menu.test.ts -t '783: keeps the restart advice' > data/k3s/busy-red.log 2>&1
