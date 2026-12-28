#!/usr/bin/env bash
set -euo pipefail
bash data/t052-s3/recheck.sh auth
bash data/t052-s3/recheck.sh scoped
bash data/t052-s3/recheck.sh typecheck
bash data/t052-s3/recheck.sh lint
