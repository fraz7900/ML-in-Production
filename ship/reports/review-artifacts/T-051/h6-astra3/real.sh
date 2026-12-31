#!/bin/bash
set -eu
flock -w 7000 /tmp/yaarian-tests-b.lock python3 data/h6-review3/real.py
