set -eu
A=$1
cd services/backend
cp "$A/mutation.mjs" .
run() {
  name=$1
  shift
  rc=0
  PROBE=$name ../../node_modules/.bin/vitest run src/backend.test.ts --no-fsModuleCache --reporter=verbose "$@" > "$A/$name.log" 2>&1 || rc=$?
  echo "$name $rc" | tee -a "$A/status.log"
  tail -9 "$A/$name.log"
}
run focused -t 'F-T-016-201|F-T-016-13'
for m in M2 M3; do run "$m" --config mutation.mjs -t F-T-016-201; done
cp -r ../backend ../instrumented
cd ../instrumented
python3 -I "$A/trace.py"
run trace -t 'with the backend stopped'
run expiry -t 'with the backend stopped and confirmed down'
run late -t "with the backend stopped and the hop's held"
run skipSQL -t 'with the backend stopped'
