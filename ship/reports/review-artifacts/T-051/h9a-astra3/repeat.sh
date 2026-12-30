#!/bin/bash
set -eu
cd data/h9a-astra3
flock -w 7000 /tmp/yaarian-tests-b.lock python3 -u matrix.py > checked.log 2>&1
flock -w 7000 /tmp/yaarian-tests-b.lock python3 -u loader-check.py > hook-fault.log 2>&1
