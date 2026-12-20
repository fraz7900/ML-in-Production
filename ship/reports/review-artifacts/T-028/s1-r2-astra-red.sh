# Run at repository root after npm ci in projects/yaarian.
set -eu
d=$(mktemp -d "$PWD/data/red-XXXXXXXX")
echo "Clean with agent-scratch-clean ${d#"$PWD"/}"
export TMPDIR=$d
git log --format='%h %p %s' b626fe9..e53d958
for ref in 4ab73b8 e53d958; do
  mkdir "$d/$ref"
  git archive "$ref":projects/yaarian/packages/shared | tar -x -C "$d/$ref"
  ln -s "$PWD/projects/yaarian/node_modules" "$d/$ref/node_modules"
  result=0
  (cd "$d/$ref" && node_modules/.bin/vitest run) || result=$?
  echo "$ref exit $result"
  if [ "$ref" = 4ab73b8 ]; then test "$result" = 1; else test "$result" = 0; fi
done
