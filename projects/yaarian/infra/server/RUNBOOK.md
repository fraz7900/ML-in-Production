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
| `erasing not ok` | something is overdue, or it could not look | [Erasing](#erasing) |
| `settings not ok` | `look.env` is wrong or others can read it | [the alarm job](README.md#the-alarm-job) |
| `lock not ok` | another look is running: wait a minute | [the alarm job](README.md#the-alarm-job) |
| `call_…` `not ok`, all its own lines `ok` | only the call failed: the address, the network or the alarm service | [the alarm job](README.md#the-alarm-job) |

A missed call in the alarm service:

- **First** (well): one of `ready` to `log` is not ok, or the call itself failed.
- **Second** (urgent): look at the `urgent` line. `ok` there means only the call failed.
- **Third** (erasing): look at the `erasing` line. `erasing ok` with `call_erasing not ok` is a delivery fault, not a late erasure.

Exit numbers:

- `look.sh`: 0 all ok and called, 1 something is not.
- `dist/staff/waiting.js`: 0 none waits, 1 some wait, 2 it could not look.
- `erase check`: 0 `result=ok`; 1 `result=late`, or `erase_failed` (it could not look: database down).
- The staff command: 0 left, 1 refused or cut off, 130 Ctrl-C.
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

**Then** the look above is all `ok` again. `restarts` and `log` can stay `not ok` for up to 10 minutes. A part that crashed starts again by itself. A part stopped with `stop` stays stopped until `up`.

What a phone gets meanwhile:

| Down | The phone |
| --- | --- |
| server | every request fails (502) |
| Postgres | requests fail (500 or 503); `/healthz` still says 200 |
| Redis | reading works; sending a message fails (503) |
| door | no connection at all |

- **Server says `startup_failed` again and again**, Postgres `password authentication failed for user "yaarian_server"`: the file and the database disagree. Type the file's `YAARIAN_DB_PASSWORD` at this hidden prompt, then start:

```sh
server exec postgres psql -U postgres -c '\password yaarian_server'
server up -d --wait
```

- Other start failures: [when something is wrong](README.md#when-something-is-wrong), [settings](../../services/backend/README.md#settings).
- **The machine started anew** (not tried): Docker starts the parts again, if Docker itself starts with the machine. Do the look.
- **Disk full** (not tried) or **memory short** (not tried): see what takes it.

```sh
df -h /
docker system df
free -m
docker stats --no-stream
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

**When** `erasing not ok` and `check` says `result=late`. With `ERASING=off`, chats are late 60 hours after they ended, and deleted accounts 29 days after deletion. With `ERASING=chats` the server does the chats; deleted accounts are still yours. With `all` the server does everything: do not erase by hand, [read this](../../services/backend/README.md#erasing-loop-and-operator-commands-t-052-f6).

```sh
server exec backend node dist/safety/erase/main.js check
```

`late=` after `due=` in the first line is chats; `kind=accounts late=` is accounts; `old_hashes=` above 0 goes away by itself within about 5 minutes. Under `off` and `chats`, `late=` of requests, consents and calls does not count.

**Do** open the database, paste the whole block, then type `\q`. It erases for good: chats ended 48 hours ago or more, and accounts deleted or closed 28 days ago or more. Reports and blocks stay.

```sh
server exec postgres psql -X -v ON_ERROR_STOP=1 -U postgres -d yaarian
```

```sql
BEGIN;
-- 1. Chats that ended for good 48 hours ago or more.
CREATE TEMP TABLE ended ON COMMIT DROP AS
  SELECT f.id FROM friendships f
  JOIN accounts a ON a.id = f.account_a JOIN accounts b ON b.id = f.account_b
  LEFT JOIN account_erasures ea ON ea.account_id = a.id LEFT JOIN account_erasures eb ON eb.account_id = b.id
  WHERE LEAST(f.removed_at, a.closed_at, b.closed_at, ea.asked_at, eb.asked_at)
    <= LEAST(now() - interval '48 hours', (SELECT line FROM erase_line WHERE id = 1));
DELETE FROM messages WHERE friendship_id IN (SELECT id FROM ended);
UPDATE friendships SET opener_asked_by = NULL, opener_prompt_id = NULL, opener_language = NULL,
  opener_interest = NULL, chat_erased_at = now()
  WHERE id IN (SELECT id FROM ended) AND chat_erased_at IS NULL;
-- 2. Accounts deleted or closed 28 days ago or more, and what hangs on them.
CREATE TEMP TABLE gone ON COMMIT DROP AS
  SELECT a.id FROM accounts a LEFT JOIN account_erasures e ON e.account_id = a.id
  WHERE a.erased_at IS NULL AND LEAST(a.closed_at, e.asked_at) <= now() - interval '28 days';
CREATE TEMP TABLE pairs ON COMMIT DROP AS SELECT id FROM friendships
  WHERE account_a IN (SELECT id FROM gone) OR account_b IN (SELECT id FROM gone);
CREATE TEMP TABLE asks ON COMMIT DROP AS SELECT id, sender, recipient FROM friend_requests
  WHERE sender IN (SELECT id FROM gone) OR recipient IN (SELECT id FROM gone);
-- Keep the mark "this account was used" before the rows that show it go.
UPDATE accounts a SET used = (ARRAY['no','answered','reached'])[GREATEST(
  array_position(ARRAY['no','answered','reached'], a.used),
  CASE WHEN a.profile_set OR EXISTS (SELECT 1 FROM friend_requests r WHERE r.sender = a.id)
      OR EXISTS (SELECT 1 FROM friend_requests r WHERE r.recipient = a.id AND NOT r.held AND r.status = 'accepted') THEN 3
    WHEN a.status <> 'closed'
      AND EXISTS (SELECT 1 FROM friend_requests r WHERE r.recipient = a.id AND NOT r.held AND r.status = 'declined') THEN 2
    ELSE 1 END)]
  WHERE a.id IN (SELECT id FROM gone UNION SELECT sender FROM asks UNION SELECT recipient FROM asks);
DELETE FROM friend_requests WHERE id IN (SELECT id FROM asks);
DELETE FROM consent_ops WHERE friendship_id IN (SELECT id FROM pairs);
DELETE FROM consent_writers WHERE friendship_id IN (SELECT id FROM pairs);
DELETE FROM consent_owners WHERE friendship_id IN (SELECT id FROM pairs);
DELETE FROM consents WHERE friendship_id IN (SELECT id FROM pairs);
DELETE FROM pair_notice WHERE friendship_id IN (SELECT id FROM pairs);
UPDATE accounts SET terms_version = NULL, email_confirmed_at = NULL, client_version = NULL, quiet_hours = NULL,
  interests = '{}', languages = '{}', bio = '', declared_adult = false, age_assurance = 'declared',
  receive_calls = false, practice_requests = false, call_settings_revision = 1, profile_set = false,
  profile_erased_at = now()
  WHERE id IN (SELECT id FROM gone) AND profile_erased_at IS NULL;
DELETE FROM messages WHERE friendship_id IN (SELECT id FROM pairs);
DELETE FROM friendships WHERE id IN (SELECT id FROM pairs);
-- Not marked erased while a call, a call request or a code still points at the account.
UPDATE accounts a SET erased_at = now() WHERE a.id IN (SELECT id FROM gone)
  AND NOT EXISTS (SELECT 1 FROM calls c WHERE a.id IN (c.caller, c.callee))
  AND NOT EXISTS (SELECT 1 FROM talk_requests t WHERE a.id IN (t.requester, t.recipient))
  AND NOT EXISTS (SELECT 1 FROM invitations i WHERE i.after_account_id = a.id AND i.expires_at > now());
COMMIT;
```

**Then** the last line is `COMMIT`, and `check` says `result=ok`. If it says `ROLLBACK`, nothing was erased: keep the error text and ask.

**Do not** touch it while `result=ok`. Do not run `erase go-on --yes` without reading the section linked above. Do not set `ERASING=all` at night.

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
3. Make new settings files with new passwords and keys, and [start](README.md#start) the server.
4. Make new invitation codes.

**Then** `/readyz` is 200. A phone with an old sign-in gets 401 and has to register again (what the app shows then: not tried).

**Do not** start from an old database volume, a disk copy or an old database file: it brings back what people erased. If you must, read [restoring](../../services/backend/README.md#restoring-from-a-backup-consent-era) first.

## A new version, and back

Comes with the version command.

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
