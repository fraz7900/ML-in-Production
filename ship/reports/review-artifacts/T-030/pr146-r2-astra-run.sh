# From services/backend, after building shared. Use only local test database.
set -u
R=$(dirname "$(realpath "$0")")
V=../../node_modules/.bin/vitest
F=src/pr141-opus-1221-1223.test.ts
export NO_COLOR=1
DB=$(node -e 'const s=require("node:fs").readFileSync("src/config.ts","utf8"); const u=new URL(process.env.DATABASE_URL || s.match(/database.default\("([^"]+)/)[1]); if(!["127.0.0.1","localhost"].includes(u.hostname)) process.exit(1);u.pathname="/yaarian_t009_test";console.log(u.href)') || exit 2
probe() {
  local config="$R/pr146-r2-astra-probes.mjs"
  case "$1" in mutant|slowbase) config="$R/pr146-astra-repro.mjs";; esac
  echo "probe $1 $2"
  MODE="$1" "$V" run "$F" -t "$2" --config "$config" --reporter=verbose
  echo "probe exit $?"
}
interfere() {
  echo "external $1 $2"
  DATABASE_URL="$DB" node "$R/pr146-opus-1621-interferer.mjs" "$PWD" "$1" 9 &
  local bg=$!
  if [[ $2 == mutant ]]; then probe mutant '1221:'; else
    "$V" run "$F" -t '1221:'
    echo "vitest exit $?"
  fi
  wait "$bg"
  echo "interferer exit $?"
}
probe first '1221: an unrelated'
probe partial 'partial setup cleanup'
for i in {1..5}; do
  echo "astra $i"
  for mode in isolation foreign miss mutant slowbase; do probe "$mode" '1221: GET answers'; done
done
for mode in now after; do for i in {1..5}; do interfere "$mode" "$i"; done; done
interfere now mutant
echo restored
"$V" run "$F" -t '1221:'
