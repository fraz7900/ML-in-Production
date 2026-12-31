cd /app/services/backend/migrations || exit 1
for f in *.sql; do
  [ -f "$f" ] || exit 1
  s=$(sha256sum "$f") || exit 1
  l=$(head -n 1 "$f") || exit 1
  printf "%s %s %s\n" "$f" "${s%% *}" "$l"
done
