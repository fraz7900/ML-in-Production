#!/bin/bash
# The round 1 reproductions, unchanged, side by side. Run under the lock.
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus || exit 1
python3 data/h3a-opus2/F-T-051-850.py > data/h3a-opus2/out-850.txt 2>&1; echo "850 exit $?"
python3 data/h3a-opus2/F-T-051-847-848.py interrupt > data/h3a-opus2/out-847.txt 2>&1 &
p847=$!
python3 data/h3a-opus2/F-T-051-847-848.py missing > data/h3a-opus2/out-848.txt 2>&1 &
p848=$!
python3 data/h3a-opus2/signals.py c-main-up c-redis hup hup-err > data/h3a-opus2/out-signals-1.txt 2>&1 &
psig=$!
wait $p847; echo "847 exit $?"
wait $p848; echo "848 exit $?"
wait $psig; echo "signals exit $?"
