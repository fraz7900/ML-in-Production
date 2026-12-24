#!/bin/bash
# faults.sh FILTER PREFIX FAULT...: the faults three at a time, each its own process with one worker.
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/data/t041-s6b2-opus-r1 || exit 1
filter="$1"; prefix="$2"; shift 2
for fault in "$@"; do
  while [ "$(jobs -rp | wc -l)" -ge 3 ]; do sleep 0.3; done
  bash run.sh "$prefix-$fault" "$filter" "$fault" &
done
wait
for fault in "$@"; do
  echo "== $fault: $(grep -E '^ +Tests ' "logs/$prefix-$fault.log") applied: $(grep -c "^$fault " logs/applied.txt)"
  grep -E '^ +× ' "logs/$prefix-$fault.log" | cut -c1-150 | head -6
done
