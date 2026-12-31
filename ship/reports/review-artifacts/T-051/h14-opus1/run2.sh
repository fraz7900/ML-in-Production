#!/usr/bin/env bash
# "An alarm came": the lines that need no part to be down, the exit numbers, an urgent report.
. /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-205-review-opus/data/h14-review/lib.sh
alarm_start
not_ok() { look | grep -v ' ok$' ; look | grep 'not ok'; echo "    (look.sh exit $(look >/dev/null; echo $?))"; }
only_bad() { local out code; out=$(look); code=$?; printf '    look.sh: exit %s; not ok: %s; all other lines ok: %s\n' "$code" "$(grep ' not ok$' <<<"$out" | tr '\n' ',')" "$(grep -c -v ' not ok$' <<<"$out")"; }
waiting() { server exec backend timeout -k 2 12 node dist/staff/waiting.js; }
note "each call fails alone: the address answers 500"
for name in well urgent erasing; do
  echo "$name" >"$here/alarm-refuses"
  echo "    refused: $name"; only_bad
done
echo none >"$here/alarm-refuses"
note "settings: others can read it; then an unknown line"
chmod 644 "$Y/look.env"; try look; chmod 600 "$Y/look.env"
note "lock: another look is running"
look >/dev/null & sleep 0.2; try look; wait $!
note "memory: the limit above what is free"
echo YAARIAN_LOOK_MIN_MEMORY_MB=999999 >>"$Y/look.env"; only_bad
sed -i '$d' "$Y/look.env"; only_bad
note "erasing stands still, result=ok"
server exec -T postgres psql -U postgres -d yaarian -c "UPDATE erase_line SET line = line - interval '30 hours'" </dev/null
only_bad
try check
LINES_MAX=6 try server logs --since 10m backend
try server exec backend node dist/safety/erase/main.js go-on
server exec -T postgres psql -U postgres -d yaarian -c "UPDATE erase_line SET line = now() - interval '48 hours'" </dev/null
only_bad
note "an urgent report"
try waiting
try people urgent
only_bad
try waiting
try people staff "$here/open-report.json"
try waiting
only_bad
note "waiting.js that cannot look"
try server exec -e DATABASE_URL=postgresql://nobody:x@127.0.0.1:27729/none backend timeout -k 2 12 node dist/staff/waiting.js
