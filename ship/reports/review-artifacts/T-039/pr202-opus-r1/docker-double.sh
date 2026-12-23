#!/usr/bin/env bash
# Stateful docker double: a container is a file $FAKE_DIR/c/<id> with its project, service and state.
# Unlike the double in the PR's test it honours the ps filters and the container ID it is given.
set -euo pipefail
echo "docker $*" >> "$FAKE_DIR/trace"
sub="$1"; shift
load() { [[ -f "$FAKE_DIR/c/$1" ]] || { echo "Error: No such object: $1" >&2; exit 1; }; . "$FAKE_DIR/c/$1"; }
save() { printf 'project=%s\nservice=%s\nrunning=%s\nhealth=%s\n' "$project" "$service" "$running" "$health" > "$FAKE_DIR/c/$1"; }
case "$sub" in
  ps)
    wantp=""; wants=""
    for a in "$@"; do
      case "$a" in *compose.project=*) wantp="${a##*=}" ;; *compose.service=*) wants="${a##*=}" ;; esac
    done
    for f in "$FAKE_DIR"/c/*; do
      [[ -e "$f" ]] || continue
      . "$f"
      [[ "$running" == true ]] || continue
      [[ -z "$wantp" || "$project" == "$wantp" ]] || continue
      [[ -z "$wants" || "$service" == "$wants" ]] || continue
      basename "$f"
    done
    ;;
  compose)
    if [[ "${FAKE_UP_FAIL:-}" == 1 ]]; then
      echo "Bind for 127.0.0.1:17881 failed: port is already allocated" >&2; exit 1
    fi
    project=yaarian-phone-test service=livekit running=true health="${FAKE_HEALTH:-healthy}"
    save "$FAKE_CID"
    # Ctrl-C reaches the whole foreground process group, the script included.
    if [[ "${FAKE_CTRL_C:-}" == 1 ]]; then kill -INT 0; /bin/sleep 1; fi
    ;;
  inspect)
    fmt="$2"; load "$3"
    case "$fmt" in
      *compose.project*) echo "$project" ;;
      *State.Health*) echo "$running $health" ;;
      *State.Running*) echo "$running" ;;
      *Config.Env*) echo 'LIVEKIT_CONFIG={"rtc":{"tcp_port":17881,"force_tcp":true,"use_external_ip":false,"node_ip":"127.0.0.1"},"room":{"auto_create":false}}' ;;
      *) exit 99 ;;
    esac
    ;;
  port) load "$1"; printf '7880/tcp -> 127.0.0.1:17880\n17881/tcp -> 127.0.0.1:17881\n' ;;
  logs) load "$1"; echo "${FAKE_LOG:-started}" ;;
  stop) load "$1"; running=false; save "$1" ;;
  *) echo "unexpected verb $sub" >&2; exit 98 ;;
esac
