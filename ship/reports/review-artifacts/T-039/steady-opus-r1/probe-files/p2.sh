#!/bin/bash
trap 'exit 0' INT
echo 1 > "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-astra/data/t039-steady-opus-r1/probe-files/p2-4063412.pid"
sleep 5 & wait
