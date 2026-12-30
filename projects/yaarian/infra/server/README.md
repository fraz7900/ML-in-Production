# The server set

Postgres, Redis and the backend on one machine (T-051 H3a). There is no front door yet: all three answer on this machine only.

## Start

From `projects/yaarian`, make the settings file **outside the repository** and private before anything is in it: `install -m 600 infra/server/server.env.example <file>`. Then fill in every `<...>`; `openssl rand -hex 32` makes each password and secret. Build the image as [the backend README](../../services/backend/README.md#build-and-image) says.

Define `server` once in each shell, with the file's absolute path for both `<file>`s, and use it for every command on the set. It passes nothing of your shell on, so no variable there can steer the set:

```sh
server() { env -i PATH="$PATH" HOME="$HOME" YAARIAN_SERVER_ENV=<file> docker compose -p yaarian-server --env-file <file> -f infra/server/docker-compose.yml "$@"; }
server up -d --wait postgres redis
bash infra/server/yaarian.sh <file> deploy <tag>
```

The staff command and the erasing job's commands run inside the server's container, with its settings:

```sh
server exec -e STAFF_NAME=s1 backend node dist/staff/main.js
server exec backend node dist/safety/erase/main.js check
```

The database lies in the volume `yaarian-server_postgres_data`. `server down` keeps it; `server down -v` destroys it. The role and both passwords are made only when that volume is new: a later change in the file changes nothing in the database.

## A new version, back, status

`bash infra/server/yaarian.sh <file> deploy <tag>`, `back` or `status`, with the settings file, which only you may read. The tag is that of a `yaarian-backend` image already on this machine; nothing is downloaded and no backup is made. It asks for `YAARIAN_BACKEND_IMAGE=yaarian-server:live` in the file and moves that tag, so `server up -d` starts the version chosen last. On a new machine, first `server up -d --wait postgres redis`, then `deploy`. Exit 0 done, 1 not done, 2 wrong use. The first user who runs it owns its lock file in `/run/lock`; another user gets `lock_not_opened`, also for `status`.

- The database never goes back. `deploy` asks for an image that has every migration of the database, the same file as in every image that is kept. `back` goes past a migration only if its first line is `-- back: yes` in every kept image that has it. With `yes` its author promises that **every** version since the last `no` runs with it, not only the one before.
- A start has to fit in ten seconds today, migrations included. A version is failed after 3 restarts or 60 s, also when an abandoned statement of a cut-off start still holds the migration lock.
- A cut off or failed command leaves a note that `status` shows: run the same command again, or after a `deploy` run `back`.
- **`back` refused and you still want it,** in this order: `server stop backend`; do what the named line or the backend README asks for **every** file that was named; `docker tag yaarian-backend:<tag> yaarian-server:live`; `server up -d --wait`; `status`. The next `deploy` or `back` takes that version over.
- Its test, which GitHub does not run: `npx tsx scripts/server-command.test.ts`.

## When something is wrong

- A start fails: `server logs postgres backend`. The server says one word, and Postgres logs no failed statement, only starts, stops and refused logins: a statement's error is seen in the server's own word, not there.
- Postgres stays unhealthy with `role "yaarian_server" does not exist` or `database "yaarian" does not exist`: the first start was cut off. Make `infra/server/init-role.sql` readable to all (`chmod 644`), run `server exec postgres psql -U postgres -f /docker-entrypoint-initdb.d/init-role.sql` (an error for what is there already is harmless), wait a few seconds (the health check asks every 5 seconds), then `server up -d --wait postgres redis` and `deploy`.
- A `deploy` or `back` says "left stopped": `deploy` a corrected version that has the database's migrations, or take the way by hand above.
- To change the server's database password, first in the database, at a prompt that shows nothing: `server exec postgres psql -U postgres -c '\password yaarian_server'`. Then `YAARIAN_DB_PASSWORD` in the file, then `server up -d --wait`.

## Try it

With Node 24 and `npm ci` done, `npm run try:server-set -- yaarian-backend:<tag>` starts the set beside whatever runs here, under a name and ports of its own and with its database in memory, prints one line for each thing that has to hold, and removes it again. It downloads nothing: the three images must be here. Its first lines say what to run if it is ever killed outright.

## What holds everywhere

Also where a ready-made platform takes the place of the machine:

- The settings of the backend README, with `DEPLOY_ENV=staging` or `production`, kept out of the repository.
- The server's database role owns its database and is no superuser and makes no role or database (`init-role.sql`). Its password is not the administrator's.
- Postgres writes no failed statement and none that works, so no value or row: the `-c` settings in `docker-compose.yml`. It still writes starts, stops, its own trouble and refused logins with the names tried.
- Redis keeps nothing on disk.
- `GET /readyz` says whether the server can work; it is never open to the outside.
- The server gets 60 s to stop.
- Only one server runs at a time.
- The server listens on `127.0.0.1` by its code: a ready-made platform needs a code change first.

## Only for one machine

- The compose files, started and restarted by Docker.
- Host networking for the server, and Postgres and Redis published on `127.0.0.1` only.
- The server's container: read-only, no capabilities, no new privileges, 512 MB.
- Container logs of at most 5 files of 10 MB each.
