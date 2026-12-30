#!/bin/bash
set -eu
cd data/h9a-astra3
flock -w 7000 /tmp/yaarian-tests-b.lock python3 -u cold.py > cold.log 2>&1
