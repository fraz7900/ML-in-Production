# Running the test server

For the first outside test: friends and chat. No calls, no practice, no payments. How it is built: [README.md](README.md).

## Before anything

The settings files lie outside the repository, readable by you only (`chmod 600`). This guide expects `~/yaarian/server.env` (the server), `door.env` (the front door) and `look.env` (the alarm job); change the paths if yours differ. In every new shell, from `projects/yaarian` ([why](README.md#start)):

```sh
server() { env -i PATH="$PATH" HOME="$HOME" YAARIAN_SERVER_ENV="$HOME/yaarian/server.env" docker compose -p yaarian-server --env-file "$HOME/yaarian/server.env" -f infra/server/docker-compose.yml "$@"; }
door() { env -i PATH="$PATH" HOME="$HOME" docker compose -p yaarian-door --env-file "$HOME/yaarian/door.env" -f infra/server/front-door/docker-compose.yml "$@"; }
```

One look at everything:

```sh
server ps -a
door ps -a
curl -s -w ' %{http_code}\n' http://127.0.0.1:3000/readyz
bash infra/server/look.sh ~/yaarian/look.env
server exec backend node dist/safety/erase/main.js check
```

All well: three parts `healthy`, the door `Up`, `{"ok":true} 200`, only `ok` lines, and `result=ok`. `look.sh` run by hand also calls the alarm addresses when all is well.

## An alarm came

Run the look above. Then:

| What you see | What it means | Go to |
| --- | --- | --- |
| `ready`, `postgres`, `redis`, `backend` `not ok` | a part is down | [A part is down](#a-part-is-down-or-does-not-start) |
| `restarts not ok` | Docker restarted a part in the last 10 minutes | [A part is down](#a-part-is-down-or-does-not-start) |
| `log not ok` | bad words in the server's last 10 minutes: `server logs --since 10m backend` | [A part is down](#a-part-is-down-or-does-not-start) |
| `disk not ok`, `memory not ok` | disk 80 % full or more; little free memory | [A part is down](#a-part-is-down-or-does-not-start) |
| `urgent not ok` | an urgent report waits, or it could not look | [An urgent report](#an-urgent-report-waits) |
| `erasing not ok` | something is overdue, erasing stands still, or it could not look | [Erasing](#erasing) |
| `settings not ok` | `look.env` is wrong or others can read it | [the alarm job](README.md#the-alarm-job) |
| `lock not ok` | another look is running: wait a minute | [the alarm job](README.md#the-alarm-job) |
| `call_…` `not ok`, all its own lines `ok` | only the call failed: the address, the network or the alarm service | [the alarm job](README.md#the-alarm-job) |

A missed call in the alarm service: look at that call's own lines. **First** (well): `ready` to `log`. **Second**: `urgent`. **Third**: `erasing`. `ok` there, with `call_…` `not ok`, means that only the call failed.

Exit numbers:

- `look.sh`: 0 all ok and called, 1 something is not. `dist/staff/waiting.js`: 0 none waits, 1 some wait, 2 it could not look.
- `erase check`: 0 `result=ok`; 1 `result=late`, or `erase_failed` (database down). The staff command: 0 left, 1 refused or cut off, 130 Ctrl-C. `yaarian.sh`: 0 done, 1 not done, 2 wrong use.
- 124: a time limit ran out, or `look.sh` was stopped from outside. 137: killed. 143: ended by a stop signal. 127: no such command (`server` or `door` is not defined in this shell).

## A part is down or does not start

**When** a part is not `healthy`, or `/readyz` is not 200.

**Do**

```sh
server ps -a
server logs --since 10m postgres redis backend
server up -d --wait
door up -d
```

**Not** `door up -d` if you closed the door yourself ([Close the door at once](#close-the-door-at-once)). **Not** any `server up -d` in this guide after `yaarian.sh` said "left stopped", or while it is under way: it starts the chosen version, which may be the one that failed ([A new version](#a-new-version-and-back)).

**Then** the look above is all `ok` again. `restarts` and `log` can stay `not ok` for up to 10 minutes. A part that crashed starts again by itself. A part stopped with `stop` stays stopped until `up`.

What a phone gets meanwhile. Server down: every request fails (502). Postgres: requests fail (500 or 503), `/healthz` still says 200. Redis: reading works, sending a message fails (503). Door: no connection at all.

- **Server says `startup_failed` again and again**, Postgres `password authentication failed for user "yaarian_server"`: the file and the database disagree. Type the file's `YAARIAN_DB_PASSWORD` at this hidden prompt, then start:

```sh
server exec postgres psql -U postgres -c '\password yaarian_server'
server up -d --wait
```

- **Server says `port_in_use`**: another program holds port 3000 or 3001; `ss -ltnp` shows which is taken. Stop that program; a server that Docker keeps restarting then starts by itself (not tried).
- Other start failures: [when something is wrong](README.md#when-something-is-wrong), [settings](../../services/backend/README.md#settings).
- **The machine started anew** (not tried): Docker starts the parts again, if Docker itself starts with the machine. Do the look.
- **Disk full** (not tried) or **memory short** (not tried): see what takes it.

```sh
df -h /; docker system df; free -m; docker stats --no-stream
```

**Do not** run `docker system prune`, `docker volume rm` or any `down -v`: the database is a volume.

## An urgent report waits

**When** `urgent not ok`.

**Do** ask, then open it in the [staff command](../../services/backend/README.md#the-staff-command) (needs a real terminal and a running server). Use your own name, `s1` to `s999`.

```sh
server exec backend timeout -k 2 12 node dist/staff/waiting.js
server exec -e STAFF_NAME=s1 backend node dist/staff/main.js
```

Type `1` (open reports), then the report's number. At the report: `p` preserve, `s` suspend, `x` ban, `e` empty bio, `c` close. Each shows what it does and happens only when you type the word it asks for. `b` goes back, `q` leaves. Menu `2` lists suspensions and lifts them.

**Then** `waiting.js` says `urgent_unopened=0 … result=ok`. Opening a report is enough to quiet the alarm; it is **not** dealt with until you close it. It stays in the list until then.

Whom to tell is decided outside this guide.

## Erasing

The server erases by itself (`ERASING=all`): ended chats, old friend requests, deleted accounts ([what and when](../../services/backend/README.md#erasing-loop-and-operator-commands-t-052-f6)). **What it erases is gone for good, and there are no backups.**

**Once, before the first person joins.** `server.env` still says `ERASING=off`, and the server is up. **Do:**

```sh
server exec backend node dist/safety/erase/main.js check
server exec backend node dist/safety/erase/main.js dry-run
```

**Then** `check` ends with `result=ok`, and on an empty server every count of the dry run is 0 (`due_chats=0 due_messages=0`, `rows=0`, `accounts=0`). Any other number: **stop**, do not switch on, ask. All 0: a person decides to write `ERASING=all` in `server.env`. Then `server up -d --wait`, and `check` again: `erasing=all`, `result=ok`.

**When `erasing not ok`. Do** the `check` above and `server logs --since 10m backend`. If the first line of `check` says `waiting_for_clock=true`, erasing stands still, **also with `result=ok`**: go to the row `erase_waits_for_clock` below. If `check` says `erase_failed`, the database is down. `result=late` means that something is past its time and still there; `late=` above 0 names the kind (first line: chats). `old_hashes=` above 0 counts too. **Then** look again after 10 minutes: a small backlog goes by itself. Words in the log:

| Word | Do |
| --- | --- |
| `erase_late` (something is overdue) | if it goes on for 10 minutes, look for `erase_failed` |
| `erase_failed` (a step did not work; it is tried again) | check the database and the disk: [a part is down](#a-part-is-down-or-does-not-start); if it keeps coming, keep the log and ask |
| `erase_waits_for_room` (a call is held; calls are off, not tried) | [operator recovery](../../services/backend/README.md#operator-recovery) |
| `erase_waits_for_clock` (erasing stopped: the clock jumped, or the server was down over a day) | compare `date -u` with another clock, then preview with `server exec backend node dist/safety/erase/main.js go-on`; `would_move_hours=0.0` means the clock went back: correct it (not tried) |

**Something is being erased that should not be. Do:** write `ERASING=off` in `server.env`, then `server up -d --wait`. **Then** `check` says `erasing=off` and nothing more is erased, apart from the [small clean-ups](../../services/backend/README.md#erasing-loop-and-operator-commands-t-052-f6). It brings nothing back. The alarm will come when something is overdue.

**Do not** erase by hand. Do not run `go-on --yes` without reading [this](../../services/backend/README.md#erasing-loop-and-operator-commands-t-052-f6): a wrong clock makes it erase too early, for good. Do not put an older version of the server than the one that ran `all` on this database.

## Close the door at once

**When** something is wrong with the test itself and nobody should get in.

**Do** `door stop`

**Then** phones cannot connect. The server, the data and the sign-ins stay, and the alarm look stays `ok`: it does not watch the door. Open again with `door up -d`.

Smaller steps:

- **No new people:** make no invitation codes, and withdraw those not yet used ([codes](../../services/backend/README.md#invitation-codes)). The sign-up with a withdrawn code answers `invitation_required`.

```sh
server exec postgres psql -U postgres -d yaarian -c "UPDATE invitations SET expires_at = now() WHERE expires_at > now();"
```

- **One person:** suspend them in the staff command, from a report on them (menu `1`, the report, `s`). Without a report the command cannot: ask somebody to report them in the app, or close the door.

**Do not** use menu `4` (lost phone) to punish: it closes the account.

## A password, a key or the settings file became known

If the whole file became known: `door stop`, change all of it, look, then `door up -d`. Make each new value with `openssl rand -hex 32` and edit the file.

| Value | It opens | Change | People |
| --- | --- | --- | --- |
| `YAARIAN_DB_PASSWORD` | all data, from this machine only | database first, then file, then start | stay signed in |
| `YAARIAN_DB_ADMIN_PASSWORD` | the whole database, from this machine only | the same | stay signed in |
| `DISCOVERY_CURSOR_SECRET` | signs list positions and the step that replaces an account | file, then start | stay signed in; an open list fails once |
| `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | calls, which are off | file, then start | nothing |
| addresses in `look.env` | somebody can keep the alarm quiet | new addresses at the alarm service, then the file | nothing |

The database passwords, at hidden prompts, then the same values in the file:

```sh
server exec postgres psql -U postgres -c '\password yaarian_server'
server exec postgres psql -U postgres -c '\password postgres'
```

Start, and look:

```sh
server up -d --wait
curl -s -w ' %{http_code}\n' http://127.0.0.1:3000/readyz
```

**Then** `{"ok":true} 200`. A changed database password also remakes Postgres; its volume keeps the data (not tried with a volume).

`door.env` holds no secret. The door's certificate key lies in its volume: if it became known, `door down -v` then `door up -d` makes new ones (not tried; asking too often runs into a limit).

## The server is lost for good

**When** the machine or its database is gone. There are no backups: the test begins anew with an empty database.

**Do**

1. If the old machine still answers: `door stop`.
2. On the new one, point the name at it and start the door first (`door up -d`): phones get an error at once instead of waiting (a real certificate: not tried).
3. Make new settings files with new passwords and keys, [start](README.md#start) the server (its first start is a [`deploy`](#a-new-version-and-back) too), and do [erasing, once](#erasing).
4. Make new invitation codes.

**Then** `/readyz` is 200. A phone with an old sign-in gets 401 and has to register again (what the app shows then: not tried).

**Do not** start from an old database volume, a disk copy or an old database file: it brings back what people erased. If you must, read [restoring](../../services/backend/README.md#restoring-from-a-backup-consent-era) first.

## A new version, and back

`yaarian.sh` starts versions and says which can start ([README](README.md#a-new-version-back-status)). `server.env` says `YAARIAN_BACKEND_IMAGE=yaarian-server:live`. How a new image gets onto this machine is not decided yet.

**When** you want another version, or a command did not end well. **Do** look first:

```sh
bash infra/server/yaarian.sh ~/yaarian/server.env status
```

It says what runs (`server:`), what is chosen, and for each version here `deploy`, `back` or `refused: …`. That does not promise that it will run: a version that had just failed still said `deploy`. **Then** use the word it shows:

```sh
bash infra/server/yaarian.sh ~/yaarian/server.env deploy <tag>
bash infra/server/yaarian.sh ~/yaarian/server.env back <tag>
```

**Then** `ready: <tag> (commit …)`. On a test computer with an empty database, nobody was answered for about 2 seconds.

- **The new one is not ready:** it goes back by itself and says `not deployed. Back in service: <tag> (commit …)`. There it took 4 seconds.
- **"left stopped" or "cut off":** `status`, then the same command again, or another version that it offers. A start also fails when another program holds one of the server's ports: the server's log then says `port_in_use`, and while the server is stopped `ss -ltnp` should show nothing on 3000 and 3001. Free them, then run the same command again. (Once a good version did not start on a test computer; we do not know why.) Until `ready:` count on nobody getting in. A version that hangs took 3 minutes to give up.
- **"Nothing was changed":** refused. On `image_not_read`, run the same command again first; if it stays, see "An image that must not count" below. `migration_no_back` is right: the database does not go back. If you still want that version: [the way by hand](README.md#a-new-version-back-status), not at night and not alone.

**Do not** start a version older than the one that ran `ERASING=all` on this database, **also if `status` offers `deploy` or `back`**: the command knows nothing about erasing. Do not remove `yaarian-server:started-…` tags; the one exception is a wrong or damaged image: README, ["An image that must not count"](README.md#a-new-version-back-status). Do not run `server up -d` while a command is under way.

## The test ends

**Stop**, keeping everything:

```sh
door stop
server stop
```

Stop the alarm timer too, or it will report a stopped server.

What holds personal data or secrets on this machine: the volume `yaarian-server_postgres_data` (accounts, chats, reports), the container logs (no personal values by design; refused logins with the names tried), the three settings files (secrets), the volume `yaarian-door_door_data` (certificate keys).

**FINAL, there is no way back** (not tried). First:

```sh
server start postgres
server exec postgres psql -U postgres -d yaarian -c "SELECT count(*) FROM reports WHERE preserved;"
```

If the count is not 0, **stop here**: preserved reports are kept at least 365 days, and this would destroy them. What to do is decided outside this guide. If it is 0:

```sh
server down -v
door down -v
rm ~/yaarian/server.env ~/yaarian/door.env ~/yaarian/look.env
```

**Then** `docker volume ls` shows neither volume.
