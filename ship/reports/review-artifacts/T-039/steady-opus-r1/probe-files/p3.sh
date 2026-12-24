#!/bin/bash
bash -c 'trap "" INT TERM; echo $$ > "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-astra/data/t039-steady-opus-r1/probe-files/p3-4063412.pid"; exec sleep 12' >/dev/null 2>&1 &
wait
