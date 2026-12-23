set -eu
out="$PWD/data"
cd projects/yaarian
runner="$PWD/node_modules/.bin/vitest"
run_file() {
  log="$out/$2.log"
  if ! YAARIAN_DB_TESTS=1 "$runner" run --maxWorkers=1 "$1" >"$log" 2>&1; then
    tail -35 "$log"
    if grep -Eqi 'timeout|timed out|too many clients' "$log"; then
      YAARIAN_DB_TESTS=1 "$runner" run --maxWorkers=1 "$1" >"$log.retry" 2>&1 || { tail -30 "$log.retry"; return 1; }
      log="$log.retry"
    else return 1; fi
  fi
  tail -24 "$log"
}
cd services/backend
rc=0
run_file src/talk-schema.test.ts pr197-r2-main || rc=1
cd "$out/astra197"
run_file review-r2.test.ts pr197-r2-own || rc=1
exit "$rc"
