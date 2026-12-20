#!/usr/bin/env bash
# Entry point kept for the documented command; the check is scripts/npm-signature-parity.mjs (T-022 fix pass 1: it
# compares the attested set AND the layout counts, and deletes its scratch only when CI=true, F-T-022-308).
# Usage (from projects/yaarian, after a warm frozen install): PARITY_SCRATCH_PARENT=<absolute dir> bash scripts/npm-signature-parity.sh
set -euo pipefail
exec node "$(dirname "${BASH_SOURCE[0]}")/npm-signature-parity.mjs"
