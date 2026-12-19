# T-016 D-025 Astra delta at 1e514a6

Run with Node 24 in a fresh review worktree with the existing local stack. The two extra race tests exercise operator recovery after a real block and check room existence, without attempting participant admission. Each test closes its own room in finally. The local database helper generates a fresh schema and Redis prefix per suite.

```bash
set -eu
R=/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-016/astra-d025-1e514a6
D="$PWD/data/d025-repro-$$"
mkdir -p "$D/tmp" "$D/head" "$D/base"
export TMPDIR="$D/tmp" npm_config_cache="$D/cache" NPM_CONFIG_IGNORE_SCRIPTS=true NPM_CONFIG_MIN_RELEASE_AGE=14 YAARIAN_DB_TESTS=1
git archive 1e514a6 | tar -x -C "$D/head"
git archive e607d31 | tar -x -C "$D/base"
export P="$D/head/projects/yaarian/services/backend"
B="$D/base/projects/yaarian/services/backend"
sed -i "s/yaarian_t009_test/yaarian_astra_delta_$$/" "$P/src/test-db.ts" "$B/src/test-db.ts"
(
  cd "$P/../.."
  npm ci --ignore-scripts
  npm run build:shared
  cd services/backend
  mkdir -p old/src
  cp -r "$B/migrations" old/
  cp "$B/src/"{db,http,config,test-db}.ts old/src/
  cp "$R/delta.test.ts" src/
  python3 - "$R" <<'PY'
from pathlib import Path
import sys
r=Path(sys.argv[1])
f=Path('src/backend.test.ts')
src=f.read_text()
i=src.index('  it("F-T-016-12:')
f.write_text(src[:i]+(r/'races.inc').read_text()+(r/'rejection.inc').read_text()+src[i:])
PY
  ../../node_modules/.bin/vitest run src/delta.test.ts src/backend.test.ts -t 'delta |F-T-016-1[23]' --reporter=verbose
)
```

The final command should exit 1 on 1e514a6. Run `agent-scratch-clean "$D"` from the worktree as the last step. Report any refusal.

* Session expiry uses the sender's own checked-out client and sets its idle_session_timeout to 250 ms. Pausing inbound reads models a delayed disconnect notification. The test observes the real lock disappear before release. It resumes database reads only after observing the new room. The error listener is installed at that point for teardown. No shared database settings change. The sender has no intermediary.
* Drain before lock checks a drained HTTP intermediary while the sender is paused, then lets the sender encounter a 503 before running the SQL. The hop forwards that single request after cleanup. This models a point-in-time drain check, not a hop kept offline throughout recovery.
* Both races leave [0, [], 1] for cleanup count, provisioning states and LiveKit count. See races.log, repeat.log and headextra.log. The extra rejection case uses a test Media adapter and loses the ambiguous row only on head.
* baseline.log runs the e762fa6 test file on e607d31. baseextra.log includes the two original R2 cases from poel0plvws/probes.patch and the injected rejection. To compare the rejection alone on base, insert rejection.inc before the F-T-016-1 test in the base harness. head.log is the full unmutated suite. Verbose focused logs omit skipped-test names.
* backend.log covers 008 to 009, concurrent alerts, refusal, statement timeout and lock ordering. mutate.py makes separate sibling copies of P before running tests. Run src/delta.test.ts in nostate, nononce, noread, noorder and nolatch. Run the backend test matching F-T-016-13: reservation in nolock and nooperator and F-T-016-12: in noalert. Each log bears the mutation name. The focused harness used an archive of the backend with the identical base dependencies and shared build. Vite warned about the omitted parent tsconfig in the first probes. The headextra rerun includes that tsconfig.
