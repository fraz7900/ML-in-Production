for group in clean small extended
do
  flock -w 7000 /tmp/yaarian-tests-b.lock bash "data/t052-s7r2-a/$group.sh" || exit 1
  if test "$group" = clean
  then
    grep -q 'vitest exit 0' data/t052-s7r2-a/base.log || exit 5
    grep -q 'lost answer unreported' data/t052-s7r2-a/check.log || exit 6
  fi
done
