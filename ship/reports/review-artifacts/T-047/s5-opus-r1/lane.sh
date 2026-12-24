#!/bin/bash
# lane.sh KEY [ENV=VALUE ...] -- KEY [ENV=VALUE ...] ...   runs one after the other
run=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s4-design/data/t047-s5-opus-r1/run.sh
go() {
  local key=$1; shift
  case $key in
    offer) bash $run src/consent-v3-routes.test.ts "seals the offer expiry" NOTE=1 "$@" ;;
    oldoffer) bash $run src/old-routes.test.ts "seals the offer expiry" NOTE=1 "$@" ;;
    era) bash $run src/consent-era.test.ts "ONE budget" NOTE=1 "$@" ;;
    oldera) bash $run src/old-era.test.ts "ONE budget" NOTE=1 "$@" ;;
    list) bash $run src/join-removal.test.ts "uncertain listing" NOTE=1 "$@" ;;
    r2) bash $run src/pr139-r2-repro.test.ts "1141" NOTE=1 "$@" ;;
    r3) bash $run src/pr139-r3-repro.test.ts "1141" NOTE=1 "$@" ;;
    token) bash $run src/backend.test.ts "same token 404" NOTE=1 "$@" ;;
    slack) bash $run src/budget.test.ts "no more time than the lock" NOTE=1 "$@" ;;
  esac | grep -vE "^⎯|Test Files|letGo|seal |too slow to try it \(\\$"
}
args=()
for word in "$@"; do
  if [ "$word" = "--" ]; then go "${args[@]}"; args=(); else args+=("$word"); fi
done
go "${args[@]}"
