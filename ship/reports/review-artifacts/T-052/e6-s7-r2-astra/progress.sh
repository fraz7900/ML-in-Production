cd data/t052-s7r2-a
date -u
for file in *.log
do
  echo "$file"
  grep -E 'Test Files|Tests  |Duration|exit |✓|×|AssertionError:|^Error:|^TypeError:' "$file" | cut -c1-365 | tail -n 16
done
if test -f marks.log; then grep 'loaded' marks.log; fi
