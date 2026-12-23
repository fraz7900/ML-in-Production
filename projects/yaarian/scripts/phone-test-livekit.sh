#!/usr/bin/env bash
set -euo pipefail

# T-039 S0 helper for the standalone phone-test LiveKit container (D-287).
# Commands: start | check | stop
# Docker is the source of truth; no container-ID file is kept.
# Callers that interrupt start must signal the whole process group and wait for it to exit before calling stop.
# Never removes a container and never names, starts, or stops the shared `yaarian` project.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
YAARIAN_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
COMPOSE_FILE="${YAARIAN_DIR}/infra/docker-compose.phone-test.yml"
DATA_DIR="${YAARIAN_DIR}/data"

PROJECT_NAME="yaarian-phone-test"
SERVICE_NAME="livekit"
EXPECTED_CONFIG='{"rtc":{"tcp_port":17881,"force_tcp":true,"use_external_ip":false,"node_ip":"127.0.0.1"},"room":{"auto_create":false}}'
EXPECTED_PORTS=$'17881/tcp -> 127.0.0.1:17881\n7880/tcp -> 127.0.0.1:17880'

fail() {
  echo "ERROR: $1" >&2
  exit 1
}

inspect_field() {
  docker inspect --format "$1" "$2" 2>/dev/null \
    || fail "Could not inspect container ${2:0:12}."
}

# Prints the single running container ID for this project, or empty if none runs.
find_running() {
  local ids count
  ids="$(docker ps --no-trunc -q --filter "label=com.docker.compose.project=${PROJECT_NAME}")" \
    || fail "Could not list running containers for ${PROJECT_NAME}; nothing was changed."
  count="$(printf '%s\n' "${ids}" | grep -c . || true)"
  if [[ "${count}" -eq 0 ]]; then
    return 0
  fi
  if [[ "${count}" -ne 1 ]]; then
    fail "Expected at most 1 running ${PROJECT_NAME} container, found ${count}; refusing to act."
  fi
  if [[ ! "${ids}" =~ ^[0-9a-f]{64}$ ]]; then
    fail "Unexpected container ID format returned for ${PROJECT_NAME}."
  fi
  printf '%s' "${ids}"
}

check_labels() {
  local cid="$1" project service
  project="$(inspect_field '{{index .Config.Labels "com.docker.compose.project"}}' "${cid}")"
  [[ "${project}" == "${PROJECT_NAME}" ]] \
    || fail "Container ${cid:0:12} has project label '${project}', expected '${PROJECT_NAME}'; refusing to act."
  service="$(inspect_field '{{index .Config.Labels "com.docker.compose.service"}}' "${cid}")"
  [[ "${service}" == "${SERVICE_NAME}" ]] \
    || fail "Container ${cid:0:12} has service label '${service}', expected '${SERVICE_NAME}'; refusing to act."
}

# Validates labels, image, health, exact LIVEKIT_CONFIG, and exact loopback ports without printing secrets.
check_container() {
  local cid="$1" expected_image image state env_dump line matches=0 matched_val="" ports_out
  check_labels "${cid}"

  expected_image="$(awk '/^    image:/ { print $2; exit }' "${COMPOSE_FILE}")"
  [[ -n "${expected_image}" ]] || fail "Could not read image from ${COMPOSE_FILE}."
  image="$(inspect_field '{{.Config.Image}}' "${cid}")"
  [[ "${image}" == "${expected_image}" ]] \
    || fail "Container ${cid:0:12} runs image '${image}', expected '${expected_image}'; a person decides about the old container."

  state="$(inspect_field '{{.State.Running}} {{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "${cid}")"
  [[ "${state}" == "true healthy" ]] \
    || fail "Container ${cid:0:12} is not running and healthy (state: ${state}); a person decides about this container."

  env_dump="$(inspect_field '{{range .Config.Env}}{{println .}}{{end}}' "${cid}")"
  while IFS= read -r line; do
    if [[ "${line}" == LIVEKIT_CONFIG=* ]]; then
      matches=$((matches + 1))
      matched_val="${line#LIVEKIT_CONFIG=}"
    fi
  done <<< "${env_dump}"
  [[ "${matches}" -eq 1 && "${matched_val}" == "${EXPECTED_CONFIG}" ]] \
    || fail "Container ${cid:0:12} has an old or unexpected LIVEKIT_CONFIG; a person decides about the old container."

  ports_out="$(docker port "${cid}" 2>/dev/null | LC_ALL=C sort)" \
    || fail "Could not read published ports of container ${cid:0:12}."
  [[ "${ports_out}" == "${EXPECTED_PORTS}" ]] \
    || fail "Container ${cid:0:12} published ports do not match exactly 127.0.0.1:17880 and 127.0.0.1:17881."
}

port_in_use() {
  node -e '
    const net = require("node:net");
    const srv = net.createServer();
    srv.once("error", (e) => process.exit(e && e.code === "EADDRINUSE" ? 0 : 2));
    srv.once("listening", () => srv.close(() => process.exit(1)));
    srv.listen(Number(process.argv[1]), "127.0.0.1");
  ' "$1"
}

cmd_start() {
  local cid port rc ids count
  cid="$(find_running)"
  if [[ -n "${cid}" ]]; then
    echo "Already running (${cid:0:12}). Use check, or stop it first." >&2
    exit 3
  fi

  for port in 17880 17881; do
    if port_in_use "${port}"; then
      fail "Host port 127.0.0.1:${port} is already taken; nothing was changed."
    else
      rc=$?
      [[ "${rc}" -eq 1 ]] || fail "Could not check whether host port 127.0.0.1:${port} is free; nothing was changed."
    fi
  done

  docker compose -p "${PROJECT_NAME}" -f "${COMPOSE_FILE}" up -d --no-deps --no-recreate --remove-orphans=false --wait --wait-timeout 60 "${SERVICE_NAME}" \
    || fail "docker compose up did not finish; a ${PROJECT_NAME} container may be starting or running. Wait for it to end, then run stop."

  ids="$(docker ps --no-trunc -q --filter "label=com.docker.compose.project=${PROJECT_NAME}" --filter "label=com.docker.compose.service=${SERVICE_NAME}")" \
    || fail "Started ${PROJECT_NAME} but could not read its container ID."
  count="$(printf '%s\n' "${ids}" | grep -c . || true)"
  [[ "${count}" -eq 1 && "${ids}" =~ ^[0-9a-f]{64}$ ]] \
    || fail "Expected 1 running ${PROJECT_NAME} ${SERVICE_NAME} container with a valid ID, found ${count}."
  check_container "${ids}"
  echo "OK: ${PROJECT_NAME} container ${ids:0:12} is running, healthy, and matches image, TCP-only config, and loopback ports."
}

cmd_check() {
  local cid
  cid="$(find_running)"
  [[ -n "${cid}" ]] || fail "No running ${PROJECT_NAME} container."
  check_container "${cid}"
  echo "OK: ${PROJECT_NAME} container ${cid:0:12} is running, healthy, and matches image, TCP-only config, and loopback ports."
}

cmd_stop() {
  local cid started_at log_file count rc
  cid="$(find_running)"
  if [[ -z "${cid}" ]]; then
    echo "Nothing runs."
    return 0
  fi
  check_labels "${cid}"

  started_at="$(inspect_field '{{.State.StartedAt}}' "${cid}")"
  umask 077
  mkdir -p "${DATA_DIR}"
  log_file="${DATA_DIR}/phone-test-livekit-$(date -u +%Y%m%dT%H%M%SZ)-${cid:0:12}.log"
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

if [[ "$#" -ne 1 ]]; then
  echo "Usage: $0 start | check | stop" >&2
  exit 1
fi

case "$1" in
  start) cmd_start ;;
  check) cmd_check ;;
  stop) cmd_stop ;;
  *)
    echo "Usage: $0 start | check | stop" >&2
    exit 1
    ;;
esac
