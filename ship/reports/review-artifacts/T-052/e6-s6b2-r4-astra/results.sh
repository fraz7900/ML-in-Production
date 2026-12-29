#!/bin/bash
set -eu
cd data/t052-s6r4-a
grep -nE 'observed:|statement time|fixed instant|seen: \[|age: |elapsed:|due_messages:|calls:|clock_behind|clock_ahead|would_move_hours=|^ ×|^ ✓|^  early:|^  ahead:' probes.log | cut -c1-162
sed -n '/one default turn and actual party sizes$/,/restore step 3 otherwise ordinary counts 205ms/p' probes.log | head -125
