#!/bin/bash
set -eu
git show 45f8d5cd09038dd8a148e9f3f402ddc6dbf783b3:projects/yaarian/services/backend/README.md | grep -n -o '.\{0,80\}within minutes.\{0,100\}'
git diff 7f1b906194012d1873944ff05f37270638202ff1 30e92209deaf946618467f1f2de5459d41da76e3 -- projects/yaarian/services/backend/src/safety/erase/{loop,*-step}.ts | grep -E '^[-+][^+-]'
git show 30e92209deaf946618467f1f2de5459d41da76e3:projects/yaarian/services/backend/src/safety/erase/report.test.ts | sed -n '215,258p'
git show 30e92209deaf946618467f1f2de5459d41da76e3:projects/yaarian/services/backend/src/safety/erase/ended.ts | head -28
git show 30e92209deaf946618467f1f2de5459d41da76e3:projects/yaarian/services/backend/src/safety/erase/line.ts | sed -n '33,84p'
git status --short
