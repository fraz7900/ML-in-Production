#!/bin/bash
set -eu
nl -ba data/t052-s6r4-a/probes.mjs | tail -40
git rev-parse HEAD
git status --short
git diff fc9b9c7d445d7008181e3271a36ba603330179a2 30e92209deaf946618467f1f2de5459d41da76e3 -- projects/yaarian/services/backend/README.md | grep -E '^[-+][^+-]' | cut -c1-450
git diff --stat 7f1b906194012d1873944ff05f37270638202ff1 30e92209deaf946618467f1f2de5459d41da76e3 -- projects/yaarian/services/backend/src/safety/erase
git show 30e92209deaf946618467f1f2de5459d41da76e3:projects/yaarian/services/backend/src/safety/erase/report.ts | grep 'return row;'
git show 30e92209deaf946618467f1f2de5459d41da76e3:projects/yaarian/services/backend/src/test-db.ts | head -75
