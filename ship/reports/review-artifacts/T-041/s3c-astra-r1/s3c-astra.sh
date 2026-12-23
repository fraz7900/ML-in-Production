set -eu
export YAARIAN_DB_TESTS=1
v=projects/yaarian/node_modules/.bin/vitest
run_suite() { "$v" run --config data/s3c-astra.config.mjs "$@"; }
if ! run_suite --maxWorkers=2 --reporter=json --outputFile=data/s3c-results.json; then
  node -e 'const r=require("./data/s3c-results.json"); for(const s of r.testResults.filter(s=>s.status==="failed")) {const msg=s.message+s.assertionResults.flatMap(t=>t.failureMessages).join(" ");if(!/too many clients|timed? ?out|timeout/i.test(msg))process.exit(1);console.log(s.name)}' > data/s3c-timeouts.txt || exit 1
  while read -r f; do run_suite --maxWorkers=1 "$f"; done < data/s3c-timeouts.txt
fi
