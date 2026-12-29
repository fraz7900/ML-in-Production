#!/bin/bash
set -eu
git diff c81e1dad3c8651953a1650fff163722338a6f5f9 7f1b906194012d1873944ff05f37270638202ff1
git diff fc9b9c7d445d7008181e3271a36ba603330179a2 30e92209deaf946618467f1f2de5459d41da76e3 --stat
cd projects/yaarian/services/backend
git show 30e92209deaf946618467f1f2de5459d41da76e3:projects/yaarian/services/backend/README.md | nl -ba | sed -n '400,533p'
git grep -n 'README.md' 30e92209deaf946618467f1f2de5459d41da76e3 -- src
git rev-parse HEAD
node -v
ls ../../node_modules/.bin/vitest
