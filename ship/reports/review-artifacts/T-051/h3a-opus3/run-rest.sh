#!/bin/bash
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus || exit 1
L="flock -w 7000 /tmp/yaarian-tests-a.lock"
echo "##### stock run"; $L python3 data/h3a-opus3/watch.py > data/h3a-opus3/out-stock.txt 2>&1; tail -1 data/h3a-opus3/out-stock.txt
echo "##### 920"; $L python3 data/h3a-opus3/cleanup.py away-full > data/h3a-opus3/out-920-run.txt 2>&1; python3 data/h3a-opus3/F-T-051-920.py --recorded; echo "920 exit $?"
echo "##### stops"
$L python3 data/h3a-opus3/extra.py tools tools-trap0 daemon-trap0 > data/h3a-opus3/out-stops-1.txt 2>&1; echo "exit $?"
$L python3 data/h3a-opus3/extra.py daemon-slow images refusal2 > data/h3a-opus3/out-stops-2.txt 2>&1; echo "exit $?"
$L python3 data/h3a-opus3/extra.py redis-probe settle-twice up-early > data/h3a-opus3/out-stops-3.txt 2>&1; echo "exit $?"
$L python3 data/h3a-opus3/extra.py cleanup-term cleanup-late away-end > data/h3a-opus3/out-stops-4.txt 2>&1; echo "exit $?"
$L python3 data/h3a-opus3/extra.py away-stop redis-hup head > data/h3a-opus3/out-stops-5.txt 2>&1; echo "exit $?"
echo "##### planted"
for f in probe-always-good member-of-another-role server-logs-a-secret postgres-probe-on-the-socket probe-always-good-shell probe-right-shell; do $L python3 data/h3a-opus3/planted.py $f >> data/h3a-opus3/out-planted.txt 2>&1; done
echo done
