# Run from the repo root after npm ci in projects/yaarian, with rollout.test.mts beside this script.
set -eu
root=$PWD
d=$(mktemp -d "$root/data/rollout-XXXXXXXX")
echo "Clean with agent-scratch-clean ${d#"$root"/}"
export TMPDIR=$d
probe=${0%compare.sh}rollout.test.mts
for ref in b626fe9 e53d958; do
  dir=$d/$ref
  mkdir -p "$dir/node_modules/@yaarian"
  git archive "$ref":projects/yaarian -- packages/shared apps/mobile/src tsconfig.base.json package.json | tar -x -C "$dir"
  git show c71c45b:projects/yaarian/services/backend/test-fixtures/revision-replies.json > "$dir/replies.json"
  cp "$probe" "$dir/rollout.test.mts"
  for dep in tsx zod @types; do ln -s "$root/projects/yaarian/node_modules/$dep" "$dir/node_modules/$dep"; done
  ln -s "$dir/packages/shared" "$dir/node_modules/@yaarian/shared"
  "$root/projects/yaarian/node_modules/.bin/tsc" -p "$dir/packages/shared/tsconfig.build.json"
  echo "$ref"
  (cd "$dir" && node --import tsx rollout.test.mts)
done
