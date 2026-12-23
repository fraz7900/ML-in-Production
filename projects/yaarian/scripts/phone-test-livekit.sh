#!/usr/bin/env bash
set -euo pipefail

# T-039 S0 helper for the standalone phone-test LiveKit container (D-287).
# Commands: start | check | stop
# Stores the full container ID under projects/yaarian/data/ (git-ignored) so nobody
# copies container IDs between terminals (F-T-020-421).
# Never removes a container and never names, starts, or stops the shared `yaarian` project.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
YAARIAN_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
COMPOSE_FILE="${YAARIAN_DIR}/infra/docker-compose.phone-test.yml"
DATA_DIR="${YAARIAN_DIR}/data"
ID_FILE="${DATA_DIR}/phone-test-livekit.id"

PROJECT_NAME="yaarian-phone-test"
SERVICE_NAME="livekit"
EXPECTED_CONFIG='{"rtc":{"tcp_port":17881,"force_tcp":true,"use_external_ip":false,"node_ip":"127.0.0.1"},"room":{"auto_create":false}}'
EXPECTED_PORTS=$'17881/tcp -> 127.0.0.1:17881\n7880/tcp -> 127.0.0.1:17880'
HEALTH_TIMEOUT_SECONDS=60
HEALTH_POLL_SECONDS=2

fail() {
  echo "ERROR: $1" >&2
  exit 1
}

read_noted_id() {
  if [[ ! -s "${ID_FILE}" ]]; then
    return 1
  fi
  local cid
  cid="$(tr -d '[:space:]' < "${ID_FILE}")"
  if [[ ! "${cid}" =~ ^[0-9a-f]{64}$ ]]; then
    fail "Recorded container ID in ${ID_FILE} is malformed; refusing to act."
  fi
  printf '%s' "${cid}"
}

check_project_label() {
  local cid="$1"
  local label
  if ! label="$(docker inspect --format '{{index .Config.Labels "com.docker.compose.project"}}' "${cid}" 2>/dev/null)"; then
    fail "Could not inspect recorded container ${cid:0:12}."
  fi
  if [[ "${label}" != "${PROJECT_NAME}" ]]; then
    fail "Container ${cid:0:12} has project label '${label}', expected '${PROJECT_NAME}'; refusing to act."
  fi
}

port_in_use() {
  local port="$1"
  node -e '
    const net = require("node:net");
    const port = Number(process.argv[1]);
    const srv = net.createServer();
    srv.once("error", (err) => {
      if (err && err.code === "EADDRINUSE") process.exit(0);
      process.exit(2);
    });
    srv.once("listening", () => {
      srv.close(() => process.exit(1));
    });
    srv.listen(port, "127.0.0.1");
  ' "${port}"
}

check_config_and_ports() {
  local cid="$1"
  local env_dump line matches=0 matched_val=""
  if ! env_dump="$(docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "${cid}" 2>/dev/null)"; then
    fail "Could not inspect environment of container ${cid:0:12}."
  fi
  while IFS= read -r line; do
    if [[ "${line}" == LIVEKIT_CONFIG=* ]]; then
      matches=$((matches + 1))
      matched_val="${line#LIVEKIT_CONFIG=}"
    fi
  done <<< "${env_dump}"

  if [[ "${matches}" -ne 1 ]]; then
    fail "Container ${cid:0:12} has ${matches} LIVEKIT_CONFIG entries, expected 1."
  fi
  if [[ "${matched_val}" != "${EXPECTED_CONFIG}" ]]; then
    fail "Container ${cid:0:12} LIVEKIT_CONFIG does not match the expected TCP-only configuration."
  fi

  local ports_out
  if ! ports_out="$(docker port "${cid}" 2>/dev/null | LC_ALL=C sort)"; then
    fail "Could not read published ports of container ${cid:0:12}."
  fi
  if [[ "${ports_out}" != "${EXPECTED_PORTS}" ]]; then
    fail "Container ${cid:0:12} published ports do not match exactly 127.0.0.1:17880 and 127.0.0.1:17881."
  fi
}

cmd_check() {
  local cid
  if ! cid="$(read_noted_id)"; then
    fail "No recorded container ID at ${ID_FILE}. Run start first."
  fi
  check_project_label "${cid}"

  local state
  if ! state="$(docker inspect --format '{{.State.Running}} {{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "${cid}" 2>/dev/null)"; then
    fail "Could not inspect health of container ${cid:0:12}."
  fi
  if [[ "${state}" != "true healthy" ]]; then
    fail "Container ${cid:0:12} is not running and healthy (state: ${state})."
  fi

  check_config_and_ports "${cid}"
  echo "OK: ${PROJECT_NAME} container ${cid:0:12} is running, healthy, and matches TCP-only config and loopback ports."
}

cmd_start() {
  local existing
  if ! existing="$(docker ps --no-trunc -q --filter "label=com.docker.compose.project=${PROJECT_NAME}")"; then
    fail "Could not list running containers for ${PROJECT_NAME}; nothing was changed."
  fi
  if [[ -n "${existing}" ]]; then
    fail "A ${PROJECT_NAME} container is already running; nothing was changed."
  fi

  local port rc
  for port in 17880 17881; do
    if port_in_use "${port}"; then
      fail "Host port 127.0.0.1:${port} is already taken; nothing was changed."
    else
      rc=$?
      if [[ "${rc}" -ne 1 ]]; then
        fail "Could not check whether host port 127.0.0.1:${port} is free; nothing was changed."
      fi
    fi
  done

  mkdir -p "${DATA_DIR}"
  docker compose -p "${PROJECT_NAME}" -f "${COMPOSE_FILE}" up -d --no-deps "${SERVICE_NAME}"

  local ids line_count
  if ! ids="$(docker ps --no-trunc -q --filter "label=com.docker.compose.project=${PROJECT_NAME}" --filter "label=com.docker.compose.service=${SERVICE_NAME}")"; then
    fail "Started ${PROJECT_NAME} but could not read its container ID."
  fi
  line_count="$(printf '%s\n' "${ids}" | grep -c . || true)"
  if [[ "${line_count}" -ne 1 ]]; then
    fail "Expected exactly 1 running ${PROJECT_NAME} container, found ${line_count}."
  fi
  local cid="${ids}"
  if [[ ! "${cid}" =~ ^[0-9a-f]{64}$ ]]; then
    fail "Unexpected container ID format returned for ${PROJECT_NAME}."
  fi
  printf '%s\n' "${cid}" > "${ID_FILE}"

  local elapsed=0 state=""
  while [[ "${elapsed}" -le "${HEALTH_TIMEOUT_SECONDS}" ]]; do
    if ! state="$(docker inspect --format '{{.State.Running}} {{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "${cid}" 2>/dev/null)"; then
      fail "Lost ability to inspect container ${cid:0:12} while waiting for health."
    fi
    if [[ "${state}" == "true healthy" ]]; then
      cmd_check
      return 0
    fi
    if [[ "${state}" != "true starting" && "${state}" != "true none" ]]; then
      fail "Container ${cid:0:12} failed to become healthy (state: ${state})."
    fi
    if [[ "${elapsed}" -ge "${HEALTH_TIMEOUT_SECONDS}" ]]; then
      break
    fi
    sleep "${HEALTH_POLL_SECONDS}"
    elapsed=$((elapsed + HEALTH_POLL_SECONDS))
  done
  fail "Timed out after ${HEALTH_TIMEOUT_SECONDS}s waiting for container ${cid:0:12} to become healthy (last state: ${state})."
}

cmd_stop() {
  local cid
  if ! cid="$(read_noted_id)"; then
    echo "Nothing runs (no recorded container ID)."
    exit 0
  fi
  check_project_label "${cid}"

  local running
  if ! running="$(docker inspect --format '{{.State.Running}}' "${cid}" 2>/dev/null)"; then
    fail "Could not inspect running state of container ${cid:0:12}."
  fi
  if [[ "${running}" != "true" ]]; then
    echo "Nothing runs (container ${cid:0:12} is already stopped)."
    exit 0
  fi

  mkdir -p "${DATA_DIR}"
  local log_file count rc
  log_file="${DATA_DIR}/phone-test-livekit-$(date -u +%Y%m%dT%H%M%SZ)-${cid:0:12}.log"
  if ! docker logs "${cid}" > "${log_file}" 2>&1; then
    fail "Could not save logs for container ${cid:0:12} before stopping; container was not stopped."
  fi

  if count="$(grep -cE 'access_token|eyJ|devkey' "${log_file}")"; then
    :
  else
    rc=$?
    if [[ "${rc}" -eq 1 ]]; then
      count=0
    else
      fail "Could not scan saved log file ${log_file}; container was not stopped."
    fi
  fi

  echo "Saved log: ${log_file} (${count} line(s) matching a token or development key)."
  if [[ "${count}" -gt 0 ]]; then
    echo "WARNING: saved log contains ${count} line(s) matching a token or development key — do not share this file: ${log_file}" >&2
  fi

  docker stop "${cid}" >/dev/null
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
