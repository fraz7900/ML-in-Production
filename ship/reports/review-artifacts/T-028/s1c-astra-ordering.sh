# F-T-028-802. Compare public contract comments with the task and confirmed-snapshot design.
set -eu
git show a7edf81:tasks/T-026.md | grep 'Doc comments state'
git show 6bc5e81:projects/yaarian/packages/shared/src/consent.ts | sed -n '20,26p'
git show a7edf81:projects/yaarian/packages/shared/src/consent.ts | sed -n '30,33p;86,110p'
git show fa063bb:projects/yaarian/docs/revision-design-addendum-watermark.md | sed -n '149,154p;197,200p'
