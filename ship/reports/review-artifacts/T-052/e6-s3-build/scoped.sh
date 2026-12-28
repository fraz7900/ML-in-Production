#!/usr/bin/env bash
set -euo pipefail
bash data/t052-s3/checks.sh 2>&1 | tee data/t052-s3/scoped.log
