#!/usr/bin/env bash
# Run from the review worktree after npm ci and shared build. Simulate a pause between lock probes on main.
set -eu
scratch=data/pr147-control-1101
mkdir -p data
mkdir "$scratch"
trap 'agent-scratch-clean "$scratch"' EXIT
git archive f05307952ec22839403d2fdac498e67a2ff41f68 projects/yaarian/{services/backend,tsconfig.base.json} | tar -x -C "$scratch"
ln -s "$PWD/projects/yaarian/node_modules" "$scratch/projects/yaarian/node_modules"
testfile=projects/yaarian/services/backend/src/cleanup-call-lock-mode.test.ts
git show "f2b570bf4bebfbc6ecba157ff534b19d5a3122c5:$testfile" | sed '/expect(await attempt(callId, "KEY SHARE"))/i\    await new Promise(resolve => setTimeout(resolve, 3500));' > "$scratch/$testfile"
if (cd "$scratch/projects/yaarian/services/backend" && ../../node_modules/.bin/vitest run src/cleanup-call-lock-mode.test.ts); then
  echo "False positive: main holds FOR UPDATE yet all probes passed" >&2
  exit 1
fi
echo "Vitest failed. Verify the failure is 55P03 at KEY SHARE before accepting this control." >&2
exit 2
