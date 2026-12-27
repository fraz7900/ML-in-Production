#!/usr/bin/env bash
set -euo pipefail
node data/k3s/run-faults.mjs pinnedMenu > data/k3s/pinned-859.log 2>&1
bash data/k3s/test.sh src/staff/k3s-menu.test.ts src/staff/k3m-rule.test.ts src/staff/k3n-repro.test.ts > data/k3s/green-corrected.log 2>&1
node data/k3s/run-faults.mjs dropsAdviceBesideReceipt neverDropsAdvice firstReadDecides failedReadUsesOldPair \
  forgetsCurrent duplicatesFailure clearsDecisionOnStay newestByTime emptyPairOpens dropsAllKept keepsFirstOnly > data/k3s/faults-final.log 2>&1
