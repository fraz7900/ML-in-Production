#!/bin/bash
set -eu
set -o pipefail
node data/t052-s6r4-a/drop.mjs 2>&1 | tee data/t052-s6r4-a/drop.log
git status --short
git rev-parse HEAD
