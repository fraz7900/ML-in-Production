set -eu
A=$1
cd services/backend
cp "$A/mutation.mjs" .
run() {
  name=$1
  shift
  rc=0
  PROBE=$name ../../node_modules/.bin/vitest run src/backend.test.ts --no-fsModuleCache --reporter=verbose "$@" > "$A/$name-fresh.log" 2>&1 || rc=$?
  echo "$name-fresh $rc" | tee -a "$A/status.log"
  tail -9 "$A/$name-fresh.log"
}
run control -t F-T-016-201
for m in M2 M3; do run "$m" --config mutation.mjs -t F-T-016-201; done
cp -r ../backend ../startup
cd ../startup
python3 -I "$A/startup.py"
run startup -t 'review split handshake'
