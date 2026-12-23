#!/bin/bash
# Stand-in for adb. All state is in $FAKE_STATE. Never talks to a phone or an adb server.
S="$FAKE_STATE"
echo "$*" >> "$S/adb.log"
pause() {
  if [[ "${FAKE_PAUSE:-}" == "$1" && ! -e "$S/at-$1" ]]; then echo x > "$S/at-$1"; sleep "${FAKE_PAUSE_SECONDS:-4}"; fi
}
if [[ "$1" == "devices" ]]; then
  pause devices
  if [[ -e "$S/adb-broken" ]]; then echo "error: serial AAA1SERIAL broken" >&2; exit 1; fi
  echo "List of devices attached"
  cat "$S/devices"
  exit 0
fi
serial="$2"
P="$S/$serial"
shift 2
if ! grep -q "^$serial" "$S/devices"; then echo "error: device '$serial' not found" >&2; exit 1; fi
if [[ -e "$S/adb-fail-remove" && "$*" == *"--remove"* ]]; then echo "error: $serial" >&2; exit 1; fi
if [[ -e "$S/adb-fail-list" && "$*" == *"--list"* ]]; then echo "error: $serial" >&2; exit 1; fi
case "$*" in
  "reverse --list")
    for f in "$P"/map_*; do
      if [[ -e "$f" ]]; then read -r a b < "$f"; echo "UsbFfs $a $b"; fi
    done ;;
  "reverse --no-rebind "*)
    f="$P/map_${3#tcp:}"
    if [[ -e "$f" ]]; then echo "adb: error: cannot rebind existing socket" >&2; exit 1; fi
    echo "$3 $4" > "$f"
    pause "add_${3#tcp:}" ;;
  "reverse --remove "*)
    pause remove
    unlink "$P/map_${3#tcp:}" || exit 1 ;;
  "shell getprop "*) echo x ;;
  "shell date +%s") date +%s ;;
  "shell pm path "*) echo "package:/x" ;;
  "shell am force-stop "*) if [[ -e "$P/app" ]]; then unlink "$P/app"; fi ;;
  "shell am start "*) echo run > "$P/app"; pause open ;;
  "shell curl "*) echo ok ;;
  *) echo "unexpected: $*" >> "$S/unexpected"; exit 99 ;;
esac
exit 0
