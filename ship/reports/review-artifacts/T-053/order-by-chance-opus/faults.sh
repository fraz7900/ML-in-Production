#!/usr/bin/env bash
# Head tests against two planted product faults: chat list in the reverse order; a bio change reaches the stored report.
O=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t053-oc-o/one.sh
bash "$O" fault-chat-order none low src/safety/erase/f7-story.test.ts & bash "$O" fault-bio-reaches none low src/bio-opener.test.ts & wait
