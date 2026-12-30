#!/bin/bash
set -eu
cd data/h9a-astra3
flock -w 7000 /tmp/yaarian-tests-b.lock python3 -u matrix.py > matrix.log 2>&1
