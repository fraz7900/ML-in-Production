#!/usr/bin/env bash
set -euo pipefail

# T-039 S0 helper for the standalone phone-test LiveKit container (D-287).
# Commands: start | check | stop
# Exit 3 from start means another run is running or starting; every other refusal/error exits 1.
# Docker is the source of truth; no container-ID file is kept.
# Callers that interrupt start must signal the whole process group and wait for it to exit before calling stop.
# With an owner token (the phone test tool), `stop <token>` waits for a running start and stops only what that start began.
# Never removes a container and never names, starts, or stops the shared `yaarian` project.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
YAARIAN_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
COMPOSE_FILE="${YAARIAN_DIR}/infra/docker-compose.phone-test.yml"
DATA_DIR="${YAARIAN_DIR}/data"
LOCK_FILE="${PHONE_TEST_LOCK_FILE:-/tmp/yaarian-phone-test-livekit.lock}"

# Beside the lock, one for the whole computer: who started which container last.
OWNER_FILE="${PHONE_TEST_OWNER_FILE:-${LOCK_FILE}.owner}"
LOCK_WAIT_SECONDS="${PHONE_TEST_LOCK_WAIT_SECONDS:-100}"

PROJECT_NAME="yaarian-phone-test"
SERVICE_NAME="livekit"
EXPECTED_CONFIG='{"rtc":{"tcp_port":17881,"force_tcp":true,"use_external_ip":false,"node_ip":"127.0.0.1"},"room":{"auto_create":false}}'
EXPECTED_PORTS=$'17881/tcp -> 127.0.0.1:17881\n7880/tcp -> 127.0.0.1:17880'
STATE_FMT='{{if .State.Health}}{{printf "%t %s" .State.Running .State.Health.Status | json}}{{else}}{{printf "%t none" .State.Running | json}}{{end}}'

fail() {
  echo "ERROR: $1" >&2
  exit 1
}

json_quote() {
  node -e 'console.log(JSON.stringify(process.argv[1]))' "$1" \
    || fail "Could not run node."
}

inspect_json() {
  docker inspect --format "$1" "$2" 2>/dev/null \
    || fail "Could not inspect container ${2:0:12}."
}

# Parses raw `docker ps --no-trunc -q` text without grep (F-T-039-221).
parse_single_id() {
  local raw="$1" allow_empty="$2"
  if [[ -z "${raw}" ]]; then
    [[ "${allow_empty}" -eq 1 ]] && return 0
    fail "Expected 1 running ${PROJECT_NAME} container, found 0."
  fi
  if [[ "${raw}" =~ ^[0-9a-f]{64}$ ]]; then
    printf '%s' "${raw}"
    return 0
  fi
  fail "Expected at most 1 running ${PROJECT_NAME} container with a valid 64-hex ID format; refusing to act."
}

find_running() {
  local raw
  raw="$(docker ps --no-trunc -q --filter "label=com.docker.compose.project=${PROJECT_NAME}")" \
    || fail "Could not list running containers for ${PROJECT_NAME}; nothing was changed."
  parse_single_id "${raw}" 1
}

check_labels() {
  local cid="$1" project project_json expected_project service service_json expected_service
  expected_project="$(json_quote "${PROJECT_NAME}")"
  expected_service="$(json_quote "${SERVICE_NAME}")"
  project_json="$(inspect_json '{{json (index .Config.Labels "com.docker.compose.project")}}' "${cid}")"
  [[ "${project_json}" == "${expected_project}" ]] \
    || fail "Container ${cid:0:12} has unexpected project label; refusing to act."
  service_json="$(inspect_json '{{json (index .Config.Labels "com.docker.compose.service")}}' "${cid}")"
  [[ "${service_json}" == "${expected_service}" ]] \
    || fail "Container ${cid:0:12} has unexpected service label; refusing to act."
}

# Compares the JSON env array via stdin so no env value ever appears on a command line (F-T-039-222).
check_env_config() {
  local cid="$1" env_json
  env_json="$(inspect_json '{{json .Config.Env}}' "${cid}")"
  printf '%s' "${env_json}" | node -e '
    const fs = require("node:fs");
    const env = JSON.parse(fs.readFileSync(0, "utf8"));
    const expected = process.argv[1];
    if (!Array.isArray(env)) process.exit(2);
    const matches = env.filter((e) => typeof e === "string" && e.startsWith("LIVEKIT_CONFIG="));
    if (matches.length !== 1 || matches[0] !== `LIVEKIT_CONFIG=${expected}`) process.exit(1);
  ' "${EXPECTED_CONFIG}" 2>/dev/null \
    || fail "Container ${cid:0:12} has an old or unexpected LIVEKIT_CONFIG; a person decides about the old container."
}

# Validates labels, image, health, exact LIVEKIT_CONFIG, and exact loopback ports without printing secrets.
check_container() {
  local cid="$1" expected_image expected_image_json image_json state_json ports_out
  check_labels "${cid}"

  expected_image="$(awk '/^    image:/ { print $2; exit }' "${COMPOSE_FILE}")"
  [[ -n "${expected_image}" ]] || fail "Could not read image from ${COMPOSE_FILE}."
  expected_image_json="$(json_quote "${expected_image}")"
  image_json="$(inspect_json '{{json .Config.Image}}' "${cid}")"
  [[ "${image_json}" == "${expected_image_json}" ]] \
    || fail "Container ${cid:0:12} runs an unexpected image (expected '${expected_image}'); a person decides about the old container."

  state_json="$(inspect_json "${STATE_FMT}" "${cid}")"
  [[ "${state_json}" == '"true healthy"' ]] \
    || fail "Container ${cid:0:12} is not running and healthy; a person decides about this container."

  check_env_config "${cid}"

  ports_out="$(docker port "${cid}" 2>/dev/null | LC_ALL=C sort)" \
    || fail "Could not read published ports of container ${cid:0:12}."
  [[ "${ports_out}" == "${EXPECTED_PORTS}" ]] \
    || fail "Container ${cid:0:12} published ports do not match exactly 127.0.0.1:17880 and 127.0.0.1:17881."
}

# Distinct exit codes: 10 = free, 11 = taken; anything else is an error (F-T-039-226).
port_in_use() {
  node -e '
    const net = require("node:net");
    const srv = net.createServer();
    srv.once("error", (e) => process.exit(e && e.code === "EADDRINUSE" ? 11 : 2));
    srv.once("listening", () => srv.close(() => process.exit(10)));
    srv.listen(Number(process.argv[1]), "127.0.0.1");
  ' "$1"
}

cmd_start() {
  local cid port rc raw
  # Child processes inherit fd 9, so if start is killed while compose up runs, the lock stays until compose ends.
  exec 9>>"${LOCK_FILE}" || fail "Could not open lock file ${LOCK_FILE}; nothing was changed."
  if flock -n -E 75 9; then
    :
  else
    rc=$?
    if [[ "${rc}" -eq 75 ]]; then
      echo "Another start is under way; nothing was changed." >&2
      exit 3
    fi
    fail "Could not acquire lock on ${LOCK_FILE}; nothing was changed."
  fi

  cid="$(find_running)"
  if [[ -n "${cid}" ]]; then
    echo "Already running (${cid:0:12}). Use check, or stop it first." >&2
    exit 3
  fi

  for port in 17880 17881; do
    if port_in_use "${port}"; then
      fail "Could not check whether host port 127.0.0.1:${port} is free; nothing was changed."
    else
      rc=$?
      if [[ "${rc}" -eq 11 ]]; then
        fail "Host port 127.0.0.1:${port} is already taken; nothing was changed."
      fi
      [[ "${rc}" -eq 10 ]] || fail "Could not check whether host port 127.0.0.1:${port} is free; nothing was changed."
    fi
  done

  # The container is made first and noted with the owner, then started: whoever dies, a running one is noted.
  # A start by hand clears the note.
  rm -f "${OWNER_FILE}" 2>/dev/null || [[ -z "${1:-}" ]] || fail "Could not write ${OWNER_FILE}; nothing was changed."
  if [[ -n "${1:-}" ]]; then
    docker compose -p "${PROJECT_NAME}" -f "${COMPOSE_FILE}" create --no-recreate --remove-orphans=false "${SERVICE_NAME}" \
      || fail "docker compose create did not finish; nothing was started."
    raw="$(docker ps -a --no-trunc -q --filter "label=com.docker.compose.project=${PROJECT_NAME}" --filter "label=com.docker.compose.service=${SERVICE_NAME}")" \
      || fail "Could not list running containers for ${PROJECT_NAME}; nothing was started."
    [[ "${raw}" != *$'\n'* ]] \
      || fail "More than one ${PROJECT_NAME} container exists: ${raw//$'\n'/ }; nothing was started."
    cid="$(parse_single_id "${raw}" 0)"
    (umask 077 && printf '%s %s\n' "$1" "${cid}" > "${OWNER_FILE}") \
      || fail "Could not write ${OWNER_FILE}; nothing was started."
  fi

  if ! docker compose -p "${PROJECT_NAME}" -f "${COMPOSE_FILE}" up -d --no-deps --no-recreate --remove-orphans=false --wait --wait-timeout 60 "${SERVICE_NAME}"; then
    raw=""
    if [[ -n "${1:-}" ]]; then raw="$(docker ps --no-trunc -q --filter "label=com.docker.compose.project=${PROJECT_NAME}")" || raw=""; fi
    [[ -z "${raw}" ]] || echo "ERROR: Container ${raw:0:12} did not become healthy." >&2
    fail "docker compose up did not finish; a ${PROJECT_NAME} container may be starting or running. Wait for it to end, then run stop."
  fi

  raw="$(docker ps --no-trunc -q --filter "label=com.docker.compose.project=${PROJECT_NAME}" --filter "label=com.docker.compose.service=${SERVICE_NAME}")" \
    || fail "Started ${PROJECT_NAME} but could not read its container ID."
  cid="$(parse_single_id "${raw}" 0)"
  check_container "${cid}"
  echo "OK: ${PROJECT_NAME} container ${cid:0:12} is running, healthy, and matches image, TCP-only config, and loopback ports."
}

cmd_check() {
  local cid
  cid="$(find_running)"
  [[ -n "${cid}" ]] || fail "No running ${PROJECT_NAME} container."
  check_container "${cid}"
  echo "OK: ${PROJECT_NAME} container ${cid:0:12} is running, healthy, and matches image, TCP-only config, and loopback ports."
}

cmd_stop() {
  local cid started_at log_file count rc owner owned
  if [[ -n "${1:-}" ]]; then
    exec 9>>"${LOCK_FILE}" || fail "Could not open lock file ${LOCK_FILE}; nothing was changed."
    if ! flock -n 9; then
      echo "LiveKit is still starting; waiting for it to finish ..." >&2
      flock -w "${LOCK_WAIT_SECONDS}" 9 || fail "LiveKit was still starting after ${LOCK_WAIT_SECONDS} s; nothing was changed."
      echo "LiveKit start has finished." >&2
    fi
  fi
  cid="$(find_running)"
  if [[ -n "${1:-}" && -n "${cid}" ]]; then
    read -r owner owned 2>/dev/null < "${OWNER_FILE}" || true
    if [[ "${owner:-}" != "$1" || "${owned:-}" != "${cid}" ]]; then
      echo "Nothing of this run is running; the LiveKit that runs now is not recognised as its own and was not changed. By hand: bash scripts/phone-test-livekit.sh stop"
      return 0
    fi
  fi
  if [[ -z "${cid}" ]]; then
    echo "Nothing runs."
    return 0
  fi
  check_labels "${cid}"

  started_at="$(inspect_json '{{json .State.StartedAt}}' "${cid}")"
  started_at="$(node -e 'console.log(JSON.parse(process.argv[1]))' "${started_at}")" \
    || fail "Could not parse start time of container ${cid:0:12}; container was not stopped."
  umask 077
  mkdir -p "${DATA_DIR}" \
    || fail "Could not create log directory ${DATA_DIR}; container ${cid:0:12} was not stopped."
  log_file="${DATA_DIR}/phone-test-livekit-$(date -u +%Y%m%dT%H%M%SZ)-${cid:0:12}.log"
  # Warn before redirection creates the file so partial/failed saves still carry the warning (F-T-039-227).
  echo "Do not share this file: it holds network addresses and device details: ${log_file}" >&2
  docker logs --since "${started_at}" "${cid}" > "${log_file}" 2>&1 \
    || fail "Could not save logs for container ${cid:0:12} before stopping; container was not stopped."

  if count="$(grep -cE 'access_token|eyJ[A-Za-z0-9_.-]{10,}' "${log_file}")"; then
    :
  else
    rc=$?
    [[ "${rc}" -eq 1 ]] && count=0 || fail "Could not scan saved log file ${log_file}; container was not stopped."
  fi

  echo "Saved log: ${log_file} (${count} line(s) matching a token). Do not share this file: it holds network addresses and device details."
  if [[ "${count}" -gt 0 ]]; then
    echo "WARNING: saved log contains ${count} line(s) matching a token — do not share this file: ${log_file}" >&2
  fi

  docker stop "${cid}" >/dev/null \
    || fail "docker stop did not finish; container ${cid:0:12} may still run. Run stop again."
  echo "Stopped container ${cid}"
}

if [[ "$#" -ne 1 ]] && ! [[ "$#" -eq 2 && "$1" != check && "$2" =~ ^[0-9a-f]{32}$ ]]; then
  echo "Usage: $0 start | check | stop" >&2
  exit 1
fi

case "$1" in
  start) cmd_start "${2:-}" ;;
  check) cmd_check ;;
  stop) cmd_stop "${2:-}" ;;
  *)
    echo "Usage: $0 start | check | stop" >&2
    exit 1
    ;;
esac
