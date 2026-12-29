set -u
git status --short
(cd projects/yaarian && npm run build -w @yaarian/shared) || exit 1
for head in 0fbaadda55986f7ffafed059742d2fb3b4064bc9 0e13d8ee4a3d5d794fb856388f426d85b1343df4 1213978d15319d744b4c55dfb2d2233692ca78df 511b043060264f9963b88902b8fa76ecfbfa825c d9279da8fa50a9095dad4c6a2c1f0435376695c2
do
  git switch --detach "$head" || exit 1
  git rev-parse HEAD
  python3 -c 'import json,subprocess
backend="projects/yaarian/services/backend/"
tracked=subprocess.check_output(["git","ls-files",backend+"src"],text=True).splitlines()
json.dump(dict(extends="../../"+backend+"tsconfig.json",include=[],files=["../../"+p for p in tracked if p.endswith(".ts")]),open("data/t052-s7r2-a/tsconfig.json","w"))'
  projects/yaarian/node_modules/.bin/tsc --noEmit -p data/t052-s7r2-a/tsconfig.json
  echo "typecheck $head exit $?"
done
cd projects/yaarian
npm run lint -- --ignore-pattern services/backend/src/zz-s4b-head-privacy.test.ts
echo "lint exit $?"
git status --short
