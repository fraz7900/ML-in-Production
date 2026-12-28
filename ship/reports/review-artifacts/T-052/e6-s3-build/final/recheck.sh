#!/usr/bin/env bash
set -euo pipefail
case "$1" in
  auth) bash data/t052-s3/checks.sh src/auth 2>&1 | tee data/t052-s3/auth-final.log ;;
  scoped) bash data/t052-s3/checks.sh 2>&1 | tee data/t052-s3/scoped-final.log ;;
  typecheck) npm --prefix projects/yaarian run typecheck 2>&1 | tee data/t052-s3/typecheck-final.log ;;
  lint) npm --prefix projects/yaarian run lint -- --ignore-pattern data/ 2>&1 | tee data/t052-s3/lint-final.log ;;
  *) exit 2 ;;
esac
