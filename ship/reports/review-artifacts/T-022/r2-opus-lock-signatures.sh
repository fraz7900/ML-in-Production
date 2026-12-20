#!/usr/bin/env bash
# T-022 round-2 Opus delta: scripts/verify-lock-signatures.mjs against the real registry, clean and with a tampered
# lockfile integrity (one character of one project entry), in git-archive copies. Network: registry.npmjs.org reads only.
# Usage, from the root of a worktree at the PR head:
#   COREPACK_HOME=<worktree>/data/<name>/corepack bash r2-opus-lock-signatures.sh <worktree>/data/<name>/locksig
set -uo pipefail
parent="${1:?scratch parent directory (git-ignored, inside the worktree)}"
mkdir -p "$parent"
echo "head: $(git rev-parse HEAD)"
fresh_copy() { local d; d="$(mktemp -d "$parent/$1.XXXXXX")"; git archive HEAD:projects/yaarian | tar -x -C "$d"; printf '%s\n' "$d"; }

v="$(fresh_copy clean)"
(cd "$v" && node scripts/verify-lock-signatures.mjs 2>&1 | tail -3); echo "=== clean: exit ${PIPESTATUS[0]} (want 0)"

v="$(fresh_copy tampered)"
# flip the last base64 character before '=' of zod@4.6.7's integrity (project document)
python3 - "$v/pnpm-lock.yaml" <<'EOF'
import re, sys
p = sys.argv[1]; t = open(p).read()
i = t.rindex("  zod@4.6.7:\n")
m = re.compile(r"integrity: (sha512-[A-Za-z0-9+/]+)(=*)\}").search(t, i)
s = m.group(1); c = "A" if s[-1] != "A" else "B"
open(p, "w").write(t[:m.start(1)] + s[:-1] + c + t[m.end(1):])
print("tampered", s[-12:], "->", (s[:-1] + c)[-12:])
EOF
(cd "$v" && node scripts/verify-lock-signatures.mjs 2>&1 | tail -3); echo "=== tampered zod integrity: exit ${PIPESTATUS[0]} (want 1)"
