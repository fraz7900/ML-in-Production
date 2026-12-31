server() {
  docker compose -p yaarian-guide-rev2-a-h14 --env-file "$YAARIAN_SERVER_ENV" -f infra/server/docker-compose.yml -f infra/server/docker-compose.try.yml "$@"
}
server exec backend node dist/safety/erase/main.js check; echo $?
if [ "$1" = off ]; then
  server exec backend node dist/safety/erase/main.js dry-run; echo $?
fi
