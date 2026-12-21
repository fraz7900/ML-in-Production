# Run from repo root with the head backend archived at data/pr139-r4-astra/projects/yaarian/services/backend and node_modules linked at its workspace root.
set -eu
out=$(realpath "${0%.sh}")
b=projects/yaarian/services/backend
orig=$PWD/$b/src/consent/era.ts
cd data/pr139-r4-astra/$b
f=src/consent/era.ts
trap 'cp "$orig" "$f"' EXIT
for m in cap mapper restore read row; do
  case $m in
    cap) pattern='1141: three'; sed '66,67c\  await db.query("SELECT set_config(\x27lock_timeout\x27, $1, true)", [`${remaining}ms`]);' "$orig" > "$f";;
    mapper) pattern='1141: three'; sed '103s/ || code === QUERY_CANCELED//' "$orig" > "$f";;
    restore) pattern='1141: the reset'; sed '74d' "$orig" > "$f";;
    read) pattern='1401:|1421:'; sed '93i\  const stored = Number((await one<{ era: string }>(pool, "SELECT era::text FROM consent_era"))!.era);
97d' "$orig" > "$f";;
    row) pattern='1161:'; sed '109s/FROM consent_era"/FROM consent_era FOR UPDATE"/' "$orig" > "$f";;
  esac
  suite=r3
  if [ "$m" = row ]; then suite=r2; fi
  if ../../node_modules/.bin/vitest run src/pr139-$suite-repro.test.ts -t "$pattern" > "$out-$m.log" 2>&1; then echo unexpected-green; fi
  cp "$orig" "$f"
  grep -E 'Tests |Error:|startup_failed|Received:' "$out-$m.log"
done
cmp "$orig" "$f"
