git switch --detach d9279da8fa50a9095dad4c6a2c1f0435376695c2
git diff --stat 30e92209 HEAD
cmp PROJECT.md /home/fraz79/projects/paseo-trial-repo/PROJECT.md
cd /home/fraz79/projects/paseo-trial-repo
cat PROJECT.local.md docs/review-protocol.md
sed -n '16,43p' docs/lessons.md
cat data/s7-fix1-brief.md
cd ship/reports/review-artifacts/T-052
ls e6-s7-r1-{astra,opus} e6-s7-fix1-build
grep -nE '^#|S7' e6-design.md
