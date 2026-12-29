cat data/t052-s7r2-a/static.log
cd /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s7-r1-opus
for log in m13,16.log m17,18.log m19,20.log h13,18.log h8,10.log
do
  grep -m 8 -E 'FAIL|Error:|AssertionError' "$log" | cut -c1-240
done
cd /home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s7-r1-astra
cat faults.sh
date -u
