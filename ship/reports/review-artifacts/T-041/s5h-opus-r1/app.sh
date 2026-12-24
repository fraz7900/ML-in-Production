#!/usr/bin/env bash
# App checks at 9338b127, one worker each, four at a time. Fault "none" is the code as it is.
S=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/data/t041-s5h-opus-r1
cd /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/projects/yaarian/apps/mobile || exit 1
one() {
  local fault=$1; shift
  local plant=$fault
  [ "$fault" = none ] && plant=
  S5E_FAULT=$plant timeout 170 ../../node_modules/.bin/jest --config "$S/jest.config.js" --runInBand "$@" 2>&1 \
    | grep -E "^Tests:|●|does not match|Cannot find|SyntaxError" | sort -u | cut -c1-200 | sed "s/^/[$fault] /"
}
one none t041-s5e t033-s3e-safety-notice t033-s3f-front late.app
one callSpeaks t041-s5e late.app &
one reportSaysBlocked t041-s5e late.app &
one chatSilent t041-s5e late.app &
wait
one controllerSilent t041-s5e late.app &
one doubtStays t041-s5e late.app &
one keptOnClose t041-s5e late.app &
wait
git status --short | head -5
