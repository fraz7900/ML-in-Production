set -eu
cd projects/yaarian/services/backend
export NODE_DISABLE_COMPILE_CACHE=1 YAARIAN_DB_TESTS=1
probe(){
  log=../../../../data/probe-$1.log
  status=0
  PROBE=$1 ../../node_modules/.bin/vitest run --no-cache --no-fsModuleCache --reporter=verbose --config ../../../../data/mutations.mjs src/consent-v3-$2.test.ts -t "$3" > "$log" 2>&1 || status=$?
  echo "$1 exit $status"
  grep -E 'applied | FAIL |Tests  |AssertionError|Error:' "$log"
  grep -q "applied $1 " "$log" && grep -Eq 'Tests  [1-9][0-9]* (failed|passed)' "$log" || exit 2
}
probe early session-wait 'reflects an own OFF'
probe split mint-facts 'A: a mint|B: a viewer'
probe late revoked-rise 'a friend.*OFF between'
probe keys session-wait 'legacy echo control'
probe toggles delivery '1301 never'
probe drop-before delivery '1301 never'
probe drop delivery '1301 never'
probe warm mint-facts '.'
probe ttl session-wait '.'
probe extra delivery 'Astra'
probe warmtest mint-facts 'Astra'
probe warm-fail mint-facts 'Astra'
probe ttl-fail mint-facts 'Astra'
probe extra-base delivery 'Astra writer-remove'
