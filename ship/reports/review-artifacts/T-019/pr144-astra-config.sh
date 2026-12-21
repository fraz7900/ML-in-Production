#!/bin/bash
# Run from repo root. No daemon, service startup or network required.
set -euo pipefail
cd projects/yaarian
export YAARIAN_LK_PORT=31840 YAARIAN_LK_UDP=31842 YAARIAN_WEBHOOK_PORT=31843
export COMPOSE_PROFILES=media
for key in devkey fixture; do
  YAARIAN_LK_KEY_NAME=$key docker compose -p yaarian-r144a -f infra/docker-compose.yml -f infra/docker-compose.webhook.yml config --format json |
    python3 -c '
import json,sys
l=json.load(sys.stdin)["services"]["livekit"]
c=json.loads(l["environment"]["LIVEKIT_CONFIG"])
assert l["network_mode"]=="host" and not l.get("ports")
assert not c["room"]["auto_create"] and c["port"]==31840
assert c["rtc"]["tcp_port"]==0 and c["rtc"]["udp_port"]==31842
assert c["webhook"]["urls"]==["http://127.0.0.1:31843/internal/livekit"]
assert c["webhook"]["api_key"]==l["command"][-1].split(":")[0], "webhook signer differs from --keys"
print("matching signer")'
done
