#!/usr/bin/env bash
set -euo pipefail
cd projects/yaarian/services/backend
node --import tsx ../../../../data/k3s/drop-db.mts
