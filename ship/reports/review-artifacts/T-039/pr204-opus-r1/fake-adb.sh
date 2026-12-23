#!/bin/bash
# Stand-in for adb. State is one file per mapping in $FAKE_ADB_STATE. Never talks to a phone.
args="$*"
state="$FAKE_ADB_STATE"
case "$args" in
  devices) printf 'List of devices attached\nAAA1\tdevice\n' ;;
  *getprop*) echo x ;;
  *"date +%s") date +%s ;;
  *"reverse --list") ls "$state" ;;
  *--no-rebind*)
    echo mapped > "$state/${5//:/_}"
    [[ "$5" == "tcp:8081" ]] && { echo "add" > "$state/../busy-add"; sleep "${FAKE_ADB_ADD_SLEEP:-0}"; } ;;
  *--remove*)
    echo "remove $5" >> "$state/../busy-remove"
    sleep "${FAKE_ADB_REMOVE_SLEEP:-0}"
    unlink "$state/${5//:/_}" ;;
  *"pm path"*) echo package:/x ;;
esac
exit 0
