#!/usr/bin/env bash
set -eu
cd projects/yaarian
grep -nE 'trustPolicy|no-downgrade|flagged' DEPENDENCIES.md
grep -qE 'trustPolicy: no-downgrade.*flagged packages are recorded below' DEPENDENCIES.md || exit 0
tail -n +173 DEPENDENCIES.md | grep -Ei 'trustPolicy|no-downgrade|flagged'
