#!/bin/bash
# On the real volume: power cut and start of all three at once, the operator's commands, ERASING=chats and all, a changed password.
S=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-194-review-astra/data/h3a-astra2
export YAARIAN_SERVER_ENV="$S/server.env"
dc() { docker compose -p yaarian-set-rev2-a --env-file "$S/server.env" -f "$S/umask/server/docker-compose.yml" "$@"; }
C="yaarian-set-rev2-a-postgres-1 yaarian-set-rev2-a-redis-1 yaarian-set-rev2-a-backend-1"
ready() { for i in $(seq 40); do [ "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:28531/readyz)" = 200 ] && { echo "ready after about $i x 0.5 s"; return; }; sleep 0.5; done; echo "NOT ready after 20 s"; }
up() { timeout 60 docker compose -p yaarian-set-rev2-a --env-file "$S/server.env" -f "$S/umask/server/docker-compose.yml" up -d --wait --pull never 2>&1 | tail -1; }
rows() { dc exec -T postgres psql -X -At -U postgres -d yaarian -c "select count(*) from probe.t"; }
echo "rows before: $(rows)"
echo "--- kill -9 of all, then all started at once"; docker kill $C >/dev/null; docker start $C >/dev/null; ready; echo "rows after: $(rows)"
echo "--- README: staff and erase, main compose file alone"
printf 'q\r' | timeout 20 script -qec "docker compose --project-name yaarian-set-rev2-a --env-file $S/server.env -f $S/umask/server/docker-compose.yml exec -e STAFF_NAME=s1 backend node dist/staff/main.js" /dev/null | tail -4; echo "staff exit ${PIPESTATUS[1]}"
dc exec -T backend node dist/safety/erase/main.js check; echo "check exit $?"
dc exec -T backend node dist/safety/erase/main.js dry-run | tail -3; echo "dry-run exit ${PIPESTATUS[0]}"
for mode in chats all; do
  sed -i "s/^ERASING=.*/ERASING=$mode/" "$S/server.env"
  echo "--- ERASING=$mode: $(up)"; ready; echo "in the server: $(dc exec -T backend printenv ERASING)"
  dc exec -T backend node dist/safety/erase/main.js check | tail -1
done
echo "--- plain down and up again"; dc down 2>&1 | tail -1; up; ready; echo "rows after down and up: $(rows)"
echo "--- stop times"; for s in backend postgres redis; do t=$(date +%s.%N); dc stop $s 2>/dev/null; echo "$s $(docker inspect -f '{{.State.ExitCode}}' yaarian-set-rev2-a-$s-1) in $(echo "$(date +%s.%N)-$t" | bc) s"; done
cp "$S/server.env" "$S/changed.env"
sed -i -E 's/^(YAARIAN_DB_PASSWORD=).*/\1newpassword12345/; s#^(DATABASE_URL=postgresql://yaarian_server:)[^@]*#\1newpassword12345#' "$S/changed.env"
echo "--- changed password in the file"; YAARIAN_SERVER_ENV="$S/changed.env" timeout 60 docker compose -p yaarian-set-rev2-a --env-file "$S/changed.env" -f "$S/umask/server/docker-compose.yml" up -d --wait --pull never 2>&1 | tail -1
dc logs --no-log-prefix backend 2>&1 | tail -2
echo "--- back"; up; ready
