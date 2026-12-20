# Run with bash at repository root after npm ci in projects/yaarian.
set -eu
git log --oneline 1518227..b626fe9
d=$(mktemp -d data/s1-red-XXXXXXXX)
echo "After inspection run agent-scratch-clean $d"
export TMPDIR="$PWD/$d"
git archive 1518227:projects/yaarian/packages/shared | tar -x -C "$d"
git show b626fe9:projects/yaarian/packages/shared/src/contracts.test.ts > "$d/src/contracts.test.ts"
ln -s "$PWD/projects/yaarian/node_modules" "$d/node_modules"
cd "$d"
node_modules/.bin/vitest run
