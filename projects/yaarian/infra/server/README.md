# The server set

Postgres, Redis and the backend on one machine (T-051 H3a). There is no front door yet: all three answer on this machine only.

## Start

Copy `server.env.example` to a file **outside the repository**, fill in every `<...>` and `chmod 600` it. Build the image as [the backend README](../../services/backend/README.md#build-and-image) says. Then, from `projects/yaarian`, with the file's absolute path in both places:

```sh
export YAARIAN_SERVER_ENV=<file>
docker compose --env-file <file> -f infra/server/docker-compose.yml up -d --wait
```

The same two settings go with every other `docker compose` command on the set. The staff command and the erasing job's commands run inside the server's container, with its settings:

```sh
docker compose --env-file <file> -f infra/server/docker-compose.yml exec -e STAFF_NAME=s1 backend node dist/staff/main.js
docker compose --env-file <file> -f infra/server/docker-compose.yml exec backend node dist/safety/erase/main.js check
```

The database lies in the volume `yaarian-server_postgres_data`. `down` keeps it; `down -v` destroys it. The role and both passwords are made only when that volume is new: a later change in the file changes nothing in the database.

## Try it

`npm run try:server-set -- yaarian-backend:<tag>` starts the set beside whatever runs here, under a name and ports of its own and with its database in memory, prints one line for each thing that has to hold, and removes it again. It downloads nothing: the three images must be here.

## What holds everywhere

Also where a ready-made platform takes the place of the machine:

- The settings of the backend README, with `DEPLOY_ENV=staging` or `production`, kept out of the repository.
- The server's database role owns its database and is no superuser and makes no role or database (`init-role.sql`). Its password is not the administrator's.
- Postgres logs no statement, value or refused row: the `-c` settings in `docker-compose.yml`.
- Redis keeps nothing on disk.
- `GET /readyz` says whether the server can work; it is never open to the outside.
- The server gets 60 s to stop.

## Only for one machine

- The compose files, started and restarted by Docker.
- Host networking for the server, which listens on `127.0.0.1` only, and Postgres and Redis published on `127.0.0.1` only.
- The server's container: read-only, no capabilities, no new privileges, 512 MB.
- Container logs of at most 5 files of 10 MB each.
