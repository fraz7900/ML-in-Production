#!/bin/bash
# No containers: what `docker compose config` makes of settings and shell variables.
S=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-194-review-astra/data/h3a-astra2
F=$S/umask/server/docker-compose.yml
show() { grep -E 'host_ip|published|^name:|image: yaarian|DISCOVERY_CURSOR|LIVEKIT_API_SECRET| PORT:' | sed -E 's/(SECRET: [^ ]{0,14}).*/\1.../' | tr -s ' \n' ' '; echo; }
export YAARIAN_SERVER_ENV="$S/server.env"
cfg() { docker compose --env-file "$S/server.env" -f "$F" config 2>&1; }
echo "plain:"; cfg | show
echo "shell has other ports and PORT:"; YAARIAN_PG_PORT=5555 YAARIAN_REDIS_PORT=6666 PORT=9999 cfg | show
echo "shell has COMPOSE_PROJECT_NAME:"; COMPOSE_PROJECT_NAME=yaarian cfg | show
for v in "0.0.0.0:15432" "15432-15440" "" ; do echo "YAARIAN_PG_PORT='$v':"; YAARIAN_PG_PORT="$v" cfg | show; YAARIAN_PG_PORT="$v" cfg | grep -iE 'invalid|error' ; done
python3 - <<'PY'
import pathlib,re
s=pathlib.Path("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-194-review-astra/data/h3a-astra2")
t=(s/"server.env").read_text()
t=re.sub(r"(?m)^DISCOVERY_CURSOR_SECRET=.*$","DISCOVERY_CURSOR_SECRET=ab$cdEFGHIJKLMNOPQRSTUVWXYZ0123456789xx",t)
t=re.sub(r"(?m)^LIVEKIT_API_SECRET=.*$","LIVEKIT_API_SECRET=ab #cdEFGHIJKLMNOPQRSTUVWXYZ0123456789x",t)
(s/"odd.env").write_text(t)
PY
echo "secrets with \$ and ' #':"; YAARIAN_SERVER_ENV="$S/odd.env" docker compose --env-file "$S/odd.env" -f "$F" config 2>&1 | grep -E 'SECRET|warn|not set'
echo "image not here, no --pull never: pull policy in the set:"; grep -c pull_policy "$F"
