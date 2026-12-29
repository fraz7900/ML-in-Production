#!/bin/bash
set -eu
git status --short
git rev-parse HEAD
grep '^/' data/t052-s6r4-a/lint.log | git check-ignore -v --stdin
cat data/t052-s6r4-a/typecheck.log
if test -f data/t052-s6r4-a/probes.log; then tail -18 data/t052-s6r4-a/probes.log; fi
