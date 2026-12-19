#!/usr/bin/env bash
# T-020 Phase 2 helper: checks prerequisites and sets up `adb reverse` for two phones.
# Usage: bash scripts/two-phone-run.sh [--check-only|--clear] SERIAL_A SERIAL_B
# It never installs packages, never downloads SDK components, and never writes files.
# Serials are only used as adb arguments; output refers to "phone A" / "phone B".
set -u

BACKEND_PORT="${YAARIAN_BACKEND_PORT:-3000}"   # app default backend origin is http://127.0.0.1:3000
LK_PORT="${YAARIAN_LK_PORT:-7880}"             # LiveKit signalling (host port from infra/docker-compose.yml)
LK_TCP="${YAARIAN_LK_TCP:-7881}"               # LiveKit RTC TCP fallback (host port)
METRO_PORT="${YAARIAN_METRO_PORT:-8081}"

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

echo "== Prerequisites =="
if command -v adb >/dev/null 2>&1; then ok "adb found"; else bad "adb not found (install is the human's job; see docs/native-build.md)"; fi
if [ -n "${JAVA_HOME:-}" ] && [ -x "${JAVA_HOME}/bin/java" ]; then ok "JAVA_HOME set (JDK present)"; else bad "JAVA_HOME not set to a JDK 17"; fi
if [ -n "${ANDROID_HOME:-}" ] && [ -d "${ANDROID_HOME}" ]; then ok "ANDROID_HOME set"; else bad "ANDROID_HOME not set to the Android SDK"; fi
if command -v node >/dev/null 2>&1; then ok "node $(node --version)"; else bad "node not found"; fi
if command -v docker >/dev/null 2>&1; then ok "docker found"; else bad "docker not found"; fi
if command -v curl >/dev/null 2>&1; then
  if curl -fsS -m 3 -o /dev/null "http://127.0.0.1:${BACKEND_PORT}/health"; then ok "backend answers on loopback :${BACKEND_PORT}/health"; else bad "backend does not answer on 127.0.0.1:${BACKEND_PORT}/health"; fi
  if curl -fsS -m 3 -o /dev/null "http://127.0.0.1:${LK_PORT}"; then ok "LiveKit answers on loopback :${LK_PORT}"; else bad "LiveKit does not answer on 127.0.0.1:${LK_PORT} (start the 'media' compose profile)"; fi
else
  bad "curl not found"
fi

if command -v adb >/dev/null 2>&1; then
  for i in 0 1; do
    state="$(adb -s "${serials[$i]}" get-state 2>/dev/null || true)"
    if [ "$state" = "device" ]; then ok "${labels[$i]} attached and authorised"; else bad "${labels[$i]} not attached/authorised (state: ${state:-none})"; fi
  done
fi

if [ "$fail" -ne 0 ]; then
  echo "Prerequisites failed; nothing was changed." >&2
  exit 1
fi
[ "$mode" = check ] && { echo "All prerequisites pass."; exit 0; }

echo "== adb reverse (TCP only) =="
for i in 0 1; do
  s="${serials[$i]}"
  if [ "$mode" = clear ]; then
    if adb -s "$s" reverse --remove-all >/dev/null 2>&1; then ok "${labels[$i]}: reverse rules removed"; else bad "${labels[$i]}: could not remove reverse rules"; fi
    continue
  fi
  # Phone-side ports are fixed: the app uses 127.0.0.1:3000 and LiveKit advertises 127.0.0.1:7881.
  r1=0
  adb -s "$s" reverse "tcp:${BACKEND_PORT}" "tcp:${BACKEND_PORT}" >/dev/null 2>&1 || r1=1
  adb -s "$s" reverse "tcp:${LK_PORT}" "tcp:${LK_PORT}" >/dev/null 2>&1 || r1=1
  adb -s "$s" reverse "tcp:7881" "tcp:${LK_TCP}" >/dev/null 2>&1 || r1=1
  adb -s "$s" reverse "tcp:${METRO_PORT}" "tcp:${METRO_PORT}" >/dev/null 2>&1 || r1=1
  if [ "$r1" -eq 0 ]; then ok "${labels[$i]}: reversed ${BACKEND_PORT}, ${LK_PORT}, 7881->${LK_TCP}, ${METRO_PORT}"; else bad "${labels[$i]}: an adb reverse failed"; fi
done
[ "$fail" -ne 0 ] && exit 1

echo "== Reminders (not checked by this script) =="
echo "  - LiveKit must run with --node-ip 127.0.0.1 (open item O-1 in docs/two-phone-run.md)."
echo "  - Backend must run with LIVEKIT_URL=ws://127.0.0.1:${LK_PORT} and DEPLOY_ENV=development."
echo "  - UDP 7882 is not reversed on purpose: audio must use the TCP fallback."
echo "  - Do not paste adb serials into the results template."
