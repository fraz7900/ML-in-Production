#!/bin/bash
set -eu
cd projects/yaarian/services/backend
read_upper() { git show 30e92209deaf946618467f1f2de5459d41da76e3:projects/yaarian/services/backend/"$1"; }
erase_source() { read_upper "src/safety/erase/$1.ts"; }
read_upper README.md | sed -n '440,452p'
for part in loop queue all-queues; do erase_source "$part"; done
erase_source report | grep -nE 'late|statement|clock|query|SELECT|line'
erase_source report.test | sed -n '1,128p;404,465p'
git ls-tree --name-only 30e92209deaf946618467f1f2de5459d41da76e3:projects/yaarian/services/backend/src/safety/erase
