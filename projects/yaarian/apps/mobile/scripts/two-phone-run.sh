#!/usr/bin/env bash
# T-020 Phase 2 helper: checks prerequisites and sets up `adb reverse` for two phones.
# Usage: bash scripts/two-phone-run.sh [--check-only|--clear] SERIAL_A SERIAL_B
# It never installs packages, never downloads SDK components, and never writes files.
# Serials are only used as adb arguments; output refers to "phone A" / "phone B".
# Setup refuses any phone port that already has a reverse rule (so every rule on those ports afterwards was
# created by this script), and --clear removes only those four mappings (never --remove-all), so unrelated
# reverse rules survive. A listing or parsing failure stops the script: no write, no "cleanup OK". A rule left on
# one of those phone ports with another host port stays in place and makes --clear fail.
set -u

BACKEND_PORT="${YAARIAN_BACKEND_PORT:-3000}"   # host backend port; the phone always uses 3000 (app default origin)
LK_PORT="${YAARIAN_LK_PORT:-7880}"             # LiveKit signalling; must stay 7880 (same on host, phone and room probe)
LK_TCP="${YAARIAN_LK_TCP:-7881}"               # host RTC TCP port; the phone always uses 7881 (advertised ICE-TCP port)
METRO_PORT="${YAARIAN_METRO_PORT:-8081}"       # host Metro port; the phone always uses 8081

mode=run
case "${1:-}" in
  --check-only) mode=check; shift ;;
  --clear) mode=clear; shift ;;
esac

if [ "$#" -ne 2 ] || [ -z "$1" ] || [ -z "$2" ] || [ "$1" = "$2" ]; then
  echo "usage: bash scripts/two-phone-run.sh [--check-only|--clear] SERIAL_A SERIAL_B (two different serials; see 'adb devices')" >&2
  exit 2
fi
serials=("$1" "$2")
labels=("phone A" "phone B")
fail=0

ok() { echo "  OK    $1"; }
bad() { echo "  FAIL  $1"; fail=1; }

# Canonical decimal 1-65535 only (no leading zero, no regex characters), checked before any probe or write.
for p in "$BACKEND_PORT" "$LK_PORT" "$LK_TCP" "$METRO_PORT"; do
  if ! [[ "$p" =~ ^[1-9][0-9]{0,4}$ ]] || [ "$p" -gt 65535 ]; then
    echo "  FAIL  invalid port '$p' (must be a plain decimal 1-65535)" >&2
    exit 1
  fi
done
if [ "$LK_PORT" != "7880" ]; then
  echo "  FAIL  YAARIAN_LK_PORT must be 7880 for this run (LIVEKIT_URL, the phone and the room probe share it)" >&2
  exit 1
fi

# Phone listener port : host target port, one pair per mapping this script owns.
phone_ports=(3000 "$LK_PORT" 7881 8081)
host_ports=("$BACKEND_PORT" "$LK_PORT" "$LK_TCP" "$METRO_PORT")
for a in 0 1 2 3; do
  for b in 0 1 2 3; do
    if [ "$a" -lt "$b" ] && [ "${phone_ports[$a]}" -eq "${phone_ports[$b]}" ]; then
      echo "  FAIL  phone listener ports overlap; nothing was changed" >&2
      exit 1
    fi
  done
done

if ! command -v adb >/dev/null 2>&1; then
  echo "  FAIL  adb not found (install is the human's job; see docs/native-build.md)" >&2
  exit 1
fi

# listing_has LISTING EXTENDED_REGEX: returns 0 match, 1 no match, 2 grep failed (never confuse the last two).
listing_has() {
  printf '%s\n' "$1" | grep -Eq "$2"
  case $? in 0) return 0 ;; 1) return 1 ;; *) return 2 ;; esac
}

if [ "$mode" = clear ]; then
  echo "== adb reverse cleanup (only this script's mappings) =="
  for i in 0 1; do
    s="${serials[$i]}"
    if ! listing="$(adb -s "$s" reverse --list 2>/dev/null)"; then bad "${labels[$i]}: not reachable, nothing removed"; continue; fi
    removed=0
    phone_fail=0
    for k in 0 1 2 3; do
      # A listing line ends "<phone side> <host side>".
      phone_side="(^|[[:space:]])tcp:${phone_ports[$k]}[[:space:]]+"
      listing_has "$listing" "${phone_side}tcp:${host_ports[$k]}[[:space:]]*\$"
      case $? in
        0)
          if adb -s "$s" reverse --remove "tcp:${phone_ports[$k]}" >/dev/null 2>&1; then removed=$((removed + 1)); else bad "${labels[$i]}: could not remove tcp:${phone_ports[$k]}"; phone_fail=1; fi ;;
        1)
          listing_has "$listing" "${phone_side}[^[:space:]]+[[:space:]]*\$"
          if [ $? -ne 1 ]; then bad "${labels[$i]}: incomplete: tcp:${phone_ports[$k]} has a rule with another host port, left in place (rerun --clear with the run's YAARIAN_* values)"; phone_fail=1; fi ;;
        *) bad "${labels[$i]}: could not parse the reverse list"; phone_fail=1; break ;;
      esac
    done
    if [ "$phone_fail" -eq 0 ]; then ok "${labels[$i]}: removed ${removed} of this run's mappings; other rules untouched"; fi
  done
  exit "$fail"
fi

echo "== Prerequisites (presence checks, except Node major version) =="
if [ -n "${JAVA_HOME:-}" ] && [ -x "${JAVA_HOME}/bin/java" ]; then ok "JAVA_HOME set (java present; native-build.md expects JDK 17)"; else bad "JAVA_HOME not set to a JDK 17"; fi
if [ -n "${ANDROID_HOME:-}" ] && [ -d "${ANDROID_HOME}" ]; then ok "ANDROID_HOME set"; else bad "ANDROID_HOME not set to the Android SDK"; fi
if node_version="$(node --version 2>/dev/null)" && [[ "$node_version" =~ ^v24\. ]]; then ok "node ${node_version}"; else bad "node 24 required (got '${node_version:-none}')"; fi
if command -v docker >/dev/null 2>&1; then
  ok "docker found"
  # Read-only: asks docker about the running LiveKit container, starts nothing. Any doubt is a failure.
  lk_project=yaarian-two-phone
  lk_override="infra/docker-compose.two-phone.yml"
  # The override's LIVEKIT_CONFIG entry, compared whole. Inspect output holds the dev key: never print it.
  lk_want='LIVEKIT_CONFIG={"rtc":{"tcp_port":7881,"force_tcp":true,"use_external_ip":false,"node_ip":"127.0.0.1"},"room":{"auto_create":false}}'
  lk_signal="7880/tcp -> 127.0.0.1:${LK_PORT}"
  lk_media="7881/tcp -> 127.0.0.1:${LK_TCP}"
  if ! lk_id="$(docker ps -q --filter "label=com.docker.compose.project=${lk_project}" --filter "label=com.docker.compose.service=livekit" --filter health=healthy 2>/dev/null)"; then
    bad "could not ask docker whether LiveKit runs with ${lk_override} (project ${lk_project})"
  elif [ -z "$lk_id" ] || [[ "$lk_id" == *$'\n'* ]]; then
    bad "no single running, healthy LiveKit in project ${lk_project}; start it with ${lk_override} (docs/two-phone-run.md section B)"
  elif ! lk_env="$(docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$lk_id" 2>/dev/null)" ||
    ! lk_cmd="$(docker inspect --format '{{json .Config.Cmd}}' "$lk_id" 2>/dev/null)" ||
    ! lk_ports="$(docker port "$lk_id" 2>/dev/null)"; then
    bad "could not read the LiveKit container config and ports to confirm ${lk_override} is applied"
  elif [[ $'\n'"$lk_env"$'\n' != *$'\n'"$lk_want"$'\n'* || "$lk_cmd" != *'"--node-ip","127.0.0.1"'* ]]; then
    bad "LiveKit was NOT started with ${lk_override} (other LIVEKIT_CONFIG or node IP); restart it as in docs/two-phone-run.md section B"
  elif [ "$lk_ports" != "$lk_signal"$'\n'"$lk_media" ] && [ "$lk_ports" != "$lk_media"$'\n'"$lk_signal" ]; then
    bad "LiveKit from ${lk_override} does not publish exactly 127.0.0.1:${LK_PORT} and 127.0.0.1:${LK_TCP} (same YAARIAN_LK_TCP as when it was started?)"
  else
    ok "LiveKit runs with ${lk_override}: healthy, force_tcp, node IP and published ports 127.0.0.1"
  fi
else
  bad "docker not found"
fi
if command -v grep >/dev/null 2>&1; then ok "grep found"; else bad "grep not found"; fi
if command -v curl >/dev/null 2>&1; then
  if curl -fsS -m 3 -o /dev/null "http://127.0.0.1:${BACKEND_PORT}/health"; then ok "backend answers on loopback :${BACKEND_PORT}/health"; else bad "backend does not answer on 127.0.0.1:${BACKEND_PORT}/health"; fi
  if curl -fsS -m 3 -o /dev/null "http://127.0.0.1:${LK_PORT}"; then ok "LiveKit answers on loopback :${LK_PORT}"; else bad "LiveKit does not answer on 127.0.0.1:${LK_PORT} (start it with infra/docker-compose.two-phone.yml, docs/two-phone-run.md section B)"; fi
else
  bad "curl not found"
fi

for i in 0 1; do
  if state="$(adb -s "${serials[$i]}" get-state 2>/dev/null)" && [ "$state" = "device" ]; then ok "${labels[$i]} attached and authorised"; else bad "${labels[$i]} not attached/authorised (state: ${state:-none})"; fi
done

if [ "$fail" -ne 0 ]; then
  echo "Prerequisites failed; nothing was changed." >&2
  exit 1
fi
if [ "$mode" = check ]; then echo "All prerequisites pass."; exit 0; fi

echo "== Checking existing adb reverse rules (any rule on a needed phone port is refused) =="
for i in 0 1; do
  if ! listing="$(adb -s "${serials[$i]}" reverse --list 2>/dev/null)"; then bad "${labels[$i]}: cannot list reverse rules"; continue; fi
  for k in 0 1 2 3; do
    listing_has "$listing" "(^|[[:space:]])tcp:${phone_ports[$k]}[[:space:]]+[^[:space:]]+[[:space:]]*\$" # phone side only
    case $? in
      0) bad "${labels[$i]}: tcp:${phone_ports[$k]} already has a reverse rule; run --clear if it is from an earlier run, else remove it yourself" ;;
      1) ;;
      *) bad "${labels[$i]}: could not parse the reverse list"; break ;;
    esac
  done
done
if [ "$fail" -ne 0 ]; then
  echo "Conflicting or unreadable reverse rules; nothing was changed." >&2
  exit 1
fi

echo "== adb reverse (TCP only) =="
for i in 0 1; do
  s="${serials[$i]}"
  r1=0
  for k in 0 1 2 3; do
    adb -s "$s" reverse --no-rebind "tcp:${phone_ports[$k]}" "tcp:${host_ports[$k]}" >/dev/null 2>&1 || r1=1
  done
  if [ "$r1" -eq 0 ]; then ok "${labels[$i]}: reversed phone 3000->${BACKEND_PORT}, ${LK_PORT}, 7881->${LK_TCP}, 8081->${METRO_PORT}"; else bad "${labels[$i]}: an adb reverse failed (run --clear to remove what was added)"; fi
done
[ "$fail" -ne 0 ] && exit 1

echo "== Reminders (not checked by this script) =="
echo "  - Keep LiveKit running from infra/docker-compose.two-phone.yml (project yaarian-two-phone, open item O-1 in docs/two-phone-run.md) until the run ends."
echo "  - Backend must run with LIVEKIT_URL=ws://127.0.0.1:${LK_PORT} and DEPLOY_ENV=development."
echo "  - UDP 7882 is not reversed on purpose: audio must use the TCP fallback."
echo "  - Do not paste adb serials into the results template."
