set -u
cd projects/yaarian/apps/mobile
export APPSIDE=1
for f in "$@"; do
 export FAULT="$f"
 node ../../node_modules/jest/bin/jest.js --config ../../../../data/f5c-s/jest.config.js --runInBand --no-cache --forceExit --testPathPatterns='__tests__/f5[bc]App.test' 2>&1 | tee "../../../../data/f5c-s/$f.log" | grep -E 'Tests:|●|^Time:|^Test Suites:'
 grep "fault $f put in" ../../../../data/f5c-s/marks.txt
done
