# Yaarian

## One local stack per worktree

`infra/docker-compose.yml` has no fixed container names, and every host port is configurable (all stay bound to
127.0.0.1). Give each worktree its own compose project and ports:

```bash
export COMPOSE_PROFILES=media   # only when LiveKit is needed; Postgres and Redis have no profile
export YAARIAN_PG_PORT=15432 YAARIAN_REDIS_PORT=16379 YAARIAN_LK_PORT=17880 YAARIAN_LK_TCP=17881 YAARIAN_LK_UDP=17882
docker compose -p yaarian-<task> -f infra/docker-compose.yml up -d --wait

export DATABASE_URL=postgres://yaarian:yaarian_dev_only@127.0.0.1:15432/yaarian # pragma: allowlist secret
export REDIS_URL=redis://127.0.0.1:16379
export LIVEKIT_URL=ws://127.0.0.1:17880

docker compose -p yaarian-<task> -f infra/docker-compose.yml down -v   # only your own project
```

The backend reads `DATABASE_URL`, `REDIS_URL` and `LIVEKIT_URL` from the environment. Defaults (5432, 6379,
7880-7882) apply when the variables are unset.
