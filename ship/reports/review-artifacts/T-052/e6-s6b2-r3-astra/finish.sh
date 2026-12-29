set -eu
test -s /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s6b2-r3-astra/result.json
test -s /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s6b2-r3-astra/report.md
cmp data/t052-s6r3-a/probes.log /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s6b2-r3-astra/probes.log
agent-scratch-clean data/t052-s6r3-a
