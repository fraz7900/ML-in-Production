#!/usr/bin/env bash
# Publish the local ship/ ledger to the `ship-ledger` branch. main is protected (PRs only), so the ledger is no
# longer committed to main; ship/ stays the working location that shipctl and every agent use.
# Usage (orchestrator, from the main checkout): bash scripts/ship_publish.sh "<commit message>"
set -euo pipefail

msg="${1:?usage: ship_publish.sh <commit message>}"
main_root="$(cd "$(git rev-parse --path-format=absolute --git-common-dir)/.." && pwd)"
ledger="${SHIP_LEDGER_DIR:-$HOME/projects/paseo-trial-ledger}"

if [[ ! -e "$ledger/.git" ]]; then
  echo "ship_publish: ledger worktree not found at $ledger" >&2
  exit 2
fi
if [[ "$(git -C "$ledger" symbolic-ref --short HEAD 2>/dev/null)" != "ship-ledger" ]]; then
  echo "ship_publish: $ledger is not on branch ship-ledger" >&2
  exit 2
fi

mkdir -p "$ledger/ship"
# critical_paths.txt is a rules file and stays on main.
rsync -a --delete --exclude critical_paths.txt "$main_root/ship/" "$ledger/ship/"
git -C "$ledger" add -A ship
if git -C "$ledger" diff --cached --quiet; then
  echo "ship_publish: ledger unchanged"
  exit 0
fi
git -C "$ledger" commit -q -m "$msg"
git -C "$ledger" push -q origin HEAD:ship-ledger
git -C "$ledger" log --oneline -1
