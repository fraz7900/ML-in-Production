#!/bin/bash
# What each joining commit differs in from what git makes by itself, and how each part survived.
cd "$(dirname "$0")/../.." || exit 1
for m in c1b0c497 701b94a2 7963f572 75dd7ff0 51428ddf e01c88f9; do
  a=$(git rev-parse "$m^1"); b=$(git rev-parse "$m^2")
  echo "=== $m = $(git log -1 --format=%s "$m")"
  out=$(git merge-tree --write-tree "$a" "$b" 2>&1); code=$?
  auto=$(printf '%s\n' "$out" | head -1)
  echo "merge-tree exit $code; $(printf '%s\n' "$out" | grep -c '^CONFLICT') conflicts"
  printf '%s\n' "$out" | grep '^CONFLICT' | head -5
  echo "-- differs from git's own result:"
  git diff --stat "$auto" "$m" | tail -8
  echo "-- against first parent:"; git diff --shortstat "$a" "$m"
done
echo "=== step 2 proof: acbbdab6 vs fdbfc5f8"; git diff --stat acbbdab6 fdbfc5f8 | tail -3
echo "=== fdbfc5f8..5327c9ca"; git log --oneline fdbfc5f8..5327c9ca; git diff --stat fdbfc5f8 5327c9ca
echo "=== main's commits not by the ours-step: is fdbfc5f8's parent held?"; git log -1 --format='%h %p %s' fdbfc5f8; git merge-base --is-ancestor fdbfc5f8^1 acbbdab6 && echo "parent of squash is in acbbdab6"
echo "=== PROJECT.md vs main"; git diff 5327c9ca HEAD -- PROJECT.md
echo "=== app: HEAD vs c137fb0e"; git diff --stat c137fb0e HEAD -- projects/yaarian/apps
echo "=== shared: HEAD vs each"; for p in e13b55f1 b5934c49 aff002ca c137fb0e 5327c9ca; do echo "$p"; git diff --stat $p HEAD -- projects/yaarian/packages/shared | tail -4; done
echo "=== backend: HEAD vs J5b"; git diff --stat 701b94a2 HEAD -- projects/yaarian/services
echo "=== outside yaarian, HEAD vs main"; git diff --stat 5327c9ca HEAD -- . ':!projects/yaarian' | tail -20
echo "=== last two own commits"; git show --stat --format=%h b2aaecb8 b7ad045f
