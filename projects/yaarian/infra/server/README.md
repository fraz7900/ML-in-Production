# The server set

Postgres, Redis and the backend on one machine (T-051 H3a). All three answer on this machine only; phones come in through [the front door](#the-front-door), a set of its own.

Something is wrong, or you have to act on the running test server: [the running guide](RUNBOOK.md).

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

`bash infra/server/yaarian.sh <file> deploy <tag>`, `back <tag>` or `status`, with the settings file, which only you may read. The tag is that of a `yaarian-backend` image already on this machine; nothing is downloaded and no backup is made. `status` says for each such image whether `deploy` or `back` would start it, or why not. The file must say `YAARIAN_BACKEND_IMAGE=yaarian-server:live`: the command moves that tag, so `server up -d` starts the version chosen last. On a new machine, first `server up -d --wait postgres redis`, then `deploy`. Exit 0 done, 1 not done, 2 wrong use. The first user who runs it owns its lock file in `/run/lock`; another user gets `lock_not_opened`.

- The database never goes back. `deploy` asks for an image that has every migration of the database. `back` also starts one that lacks some, if every started image that has them says `-- back: yes` in their first line and it has no migration of its own that is not applied. With `yes` the author promises that **every** version since the last `no` runs with it.
- A changed migration needs a new file name, also one that failed or was never applied. Two different files for an applied migration come only from starts by hand: compare the real tables with both files, then remove the wrong image as below, "An image that must not count"; when in doubt, change nothing.
- Every image that the command started keeps the tag `yaarian-server:started-<id>`. Do not remove these: they are what `back` knows. Only two exceptions: two different files (above), and a damaged image. One without another tag: `docker tag <id> yaarian-backend:<name>`.
- `image_not_read`: run the command again first. An image that cannot be read again and again is damaged: remove it as below, "An image that must not count".
- A start has to fit in ten seconds today, migrations included. A version is failed after 3 restarts or 60 s.
- After a cut off command run the same command again; only the way back by itself is lost then.
- **An image that must not count** (wrong or damaged), in this order. Set no `yaarian-server` tag by hand: it counts as proof that its image ran.
  1. Its id stands in `docker image ls yaarian-backend`, in the line of the tag that the refusal names (or the refusal names only the id). Write it down.
  2. What holds it: `docker image ls yaarian-server` shows its mark (`started-<id>`) and `live`. The server's containers, each with its image's id and state: `server ps -a -q backend | xargs -r docker inspect -f '{{slice .Id 0 12}} {{slice .Image 7 19}} {{.State.Status}}'`. Nothing holds it: remove nothing and choose another version. Only the mark: go to step 4, the server stays as it is.
  3. Only if a container that runs holds it: the server goes down, with no way back by itself. Before that, choose the version to come up. It needs every migration of the database (`server exec postgres psql -U yaarian_server -d yaarian -Atc 'SELECT filename FROM schema_migrations ORDER BY 1'` shows them, `docker run --rm --pull never --network none --entrypoint ls yaarian-backend:<tag> /app/services/backend/migrations` shows an image's), and `status` must not say `image_without_commit` for it. If `status` says `not known` for it because another image cannot be read, ask that image itself: `docker image inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' yaarian-backend:<tag>`. A good answer is 7 to 40 characters of `0-9` and `a-f`; an empty line or `unknown` is not. If none fits, build one first, while the old one still serves.
  4. Remove what step 2 showed with this id, nothing else. First see that the image has a `yaarian-backend` tag; if not, `docker tag <id> yaarian-backend:<name>` with a name that `docker image ls yaarian-backend` does not show yet, and look that the name now stands there with this id. If Docker says `No such image` to that `docker tag`, the image is gone already: only its container is left to remove. Then its containers (`docker rm <container>` for the stopped ones first, then `docker stop` and `docker rm` for the one that runs), its mark (`docker rmi yaarian-server:started-<id>`), and `docker rmi yaarian-server:live` if `live` has this id. A container of another image stays: it may be the only record that this image ran.
  5. `bash infra/server/yaarian.sh <file> deploy <tag>`: it sets `:live` itself. A refusal now names something else that is true: settle that, and remove nothing that step 2 did not show. Another damaged image goes through these steps from 1.
  6. What the removed image's files said no longer counts, its `no` included, and a changed file under the same name is no longer noticed. So do not go `back` past a migration that this image had applied, also where the command would allow it. Where `status` lists the versions at all (Postgres and Redis up), it goes on to name a damaged image as not usable while it is on the machine.
- **Refused and you still want it,** in this order:
  1. `server stop backend`.
  2. Run the same `deploy` or `back` again. It now names **every** file that the way back is refused for, also one applied after the first refusal. Three refusals hide others. `image_without_commit` names no file at all: build that image again with its commit (do not start it by hand). `migration_changed` names the first file alone: settle it (above). After either, run the command again. `migration_mixed` (the image lacks a migration of the database and has one that the database does not) is not said while `migration_no_back` or `migration_unknown` is: compare the image's files with the table `schema_migrations` yourself.
  3. Do what the named line or the backend README asks for each of them. If the command says anything other than a refusal of the rule (`database_not_asked`, `image_not_read`, …), do not go on.
  4. Give the image its mark, without which the command does not know later that this version ran: `docker tag yaarian-backend:<tag> yaarian-server:started-<id>`, with the id that `docker image ls yaarian-backend` shows.
  5. `docker tag yaarian-backend:<tag> yaarian-server:live`; `server up -d --wait`; `status`.
- Its test, which GitHub does not run: `npx tsx scripts/server-command.test.ts`.

## The front door

Caddy speaks HTTPS to the phones and passes only `/v1/*` and `GET /healthz` on to the server. Nothing else reaches the server: a well-formed request for another path gets an empty 404 from the door (`OPTIONS *` gets its 200). Its set, `front-door/`, has a settings file of its own with no secret: copy `front-door/door.env.example` outside the repository and fill it in. From `projects/yaarian`, with `<file>` its absolute path:

```sh
door() { env -i PATH="$PATH" HOME="$HOME" docker compose -p yaarian-door --env-file <file> -f infra/server/front-door/docker-compose.yml "$@"; }
door up -d
```

To see that it works: look at `door logs door`, and `https://<name>/healthz` must give 200.

The door gets the certificate for `DOOR_DOMAIN` by itself, so the name must point to the machine and ports 80 and 443 must be open to it. Certificates lie in the volume `yaarian-door_door_data`: `door down` keeps it. Starting, stopping or replacing the door never touches the server.

The door adds no header that names the caller, takes away those a caller sends, never repeats a request, and writes no access log and no record of a request, also not of a failed one. What it notes of a handshake is written without the caller's address or the name asked for. A refused body over the server's limit, also just over it, can arrive as an empty 502 instead of 413: to be looked at again before the first upload is opened. It does not hold off a flood: a limit on new connections per address belongs in the machine's firewall.

`npx tsx scripts/try-front-door.ts yaarian-backend:<tag>` tries it on this computer, with the server set and a certificate of the door's own, prints one line for each thing that has to hold, and removes everything again. It does not try a certificate from outside, the real ports, IPv6 or a phone.

## When something is wrong

- A start fails: `server logs postgres backend`. The server says one word, and Postgres logs no failed statement, only starts, stops and refused logins: a statement's error is seen in the server's own word, not there.
- Postgres stays unhealthy with `role "yaarian_server" does not exist` or `database "yaarian" does not exist`: the first start was cut off. Make `infra/server/init-role.sql` readable to all (`chmod 644`), run `server exec postgres psql -U postgres -f /docker-entrypoint-initdb.d/init-role.sql` (an error for what is there already is harmless), wait a few seconds (the health check asks every 5 seconds), then `server up -d --wait postgres redis` and `deploy`.
- A `deploy` or `back` says "left stopped": `status` says what can be started. Else `deploy` a corrected version (a new file name for a changed migration), or take the way by hand above.
- To change the server's database password, first in the database, at a prompt that shows nothing: `server exec postgres psql -U postgres -c '\password yaarian_server'`. Then `YAARIAN_DB_PASSWORD` in the file, then `server up -d --wait`.

## The alarm job

`bash infra/server/look.sh <settings file>` looks once, prints `ok` or `not ok` for each thing, and calls three private addresses, each only while its part is well, so a "dead man's switch" service that misses a call can write to you. The file holds lines `NAME=value`, is never run, is under 10,000 bytes, and only you may read it (`chmod 600`): the addresses `YAARIAN_LOOK_WELL_URL`, `YAARIAN_LOOK_URGENT_URL` and `YAARIAN_LOOK_ERASING_URL`, without a name or password in them. What starts it every minute (a systemd timer) comes with the rented machine.

- No first call: the machine or the server is not well. No second: an urgent report waits unopened, or that could not be seen.
- A missed second or third call can also mean only that the call itself failed. Then the look prints `urgent ok` or `erasing ok`, and `not ok` only on `call_urgent` or `call_erasing`.
- The first call can stay away for up to ten minutes after trouble that is over (Docker restarted a part, words in the log), so give the service a longer grace time than that.
- `lock not ok`: another look is still running on this settings file or set, or the lock file `/run/lock/<project>-look.lock` cannot be opened; nothing was looked at or called.
- No third: `erase check` did not say `result=ok`: with `ERASING=off` or `chats` a chat or a deleted account can be overdue until you switch erasing on or erase the rest by hand, with `all` something is overdue. Or its first line did not say `waiting_for_clock=false`: erasing stands still, also while the result is `ok`.
- Other lines it may hold: `YAARIAN_LOOK_PORT` (the file's `PORT`, 3000), `YAARIAN_LOOK_PROJECT` (`yaarian-server`), `YAARIAN_LOOK_MIN_MEMORY_MB` (256, an estimate). Its test is `npx tsx scripts/look.test.ts`; GitHub does not run it.

## Try it

With Node 24 and `npm ci` done, `npm run try:server-set -- yaarian-backend:<tag>` starts the set beside whatever runs here, under a name and ports of its own and with its database in memory, prints one line for each thing that has to hold, and removes it again. It downloads nothing: the three images must be here. Its first lines say what to run if it is ever killed outright.

## No private value in a log

`npx tsx scripts/try-server-logs.ts yaarian-backend:<tag>` starts the set the same way, lets people use it with values made for that run (message, bio, handle, account ids, keys, codes, passwords, the caller's address and the headers that name a phone or an address, and more), sends wrong requests, has Postgres cancel a statement, stops Redis, stops and kills Postgres and the backend, and kills one Postgres process (Redis is only stopped, never killed). Then it stops all three and reads everything every container wrote, once, also as URL-encoded, base64, hex, a list of bytes and JSON escapes. It prints what kind of value stands where and on how many lines, never the value. The data here lie in memory, so a real crash recovery from disk is not what is seen.

Not searched: a push token (the server has none), and a value cut shorter or split over two lines, which is not found (only the first 16 letters of a session key are searched by themselves).

What it does not try: calls, practice, and the front door, which has a try-out of its own.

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
- The front door: a ready-made platform brings its own.
- Host networking for the server, and Postgres and Redis published on `127.0.0.1` only.
- The server's container: read-only, no capabilities, no new privileges, 512 MB.
- Container logs of at most 5 files of 10 MB each.
