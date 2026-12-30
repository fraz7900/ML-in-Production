"""More stops, by the round 2 harness stops.py with cases of this review added. Usage: extra.py <case>...  (side by side)."""
import pathlib
import sys

source = (pathlib.Path(__file__).resolve().parent / "stops.py").read_text()
# Own cases: while the new health check runs with Redis stopped; a second Ctrl-C while the clean-up waits its 3 s; a stop
# during the clean-up after a check that failed; the daemon question slow or answered in spite of the stop.
mine = '''
CASES.update({
    "redis-probe": dict(after="Redis keeps nothing", wait=1.6, act="ctrl-c"),
    "settle-twice": dict(after="/readyz:", wait=0.3, act="ctrl-c-twice"),
    "daemon-slow": dict(after="project ", wait=0.6, act="ctrl-c", docker='case "$*" in "version") sleep 2;; esac\\n'),
    "daemon-trap0": dict(after="project ", wait=0.6, act="ctrl-c", docker='case "$*" in "version") trap "exit 0" TERM; sleep 2 & wait;; esac\\n'),
    "images": dict(after="settings file in", wait=0.0, act="ctrl-c"),
})
'''
source = source.replace("\n\ndef project_of(", mine + "\n\ndef project_of(", 1)
source = source.replace('''            elif act == "ctrl-backslash":''', '''            elif act == "ctrl-c-twice":
                os.write(fd, b"\\x03")
                time.sleep(2.0)
                os.write(fd, b"\\x03")
            elif act == "ctrl-backslash":''', 1)
exec(compile(source, str(pathlib.Path(__file__).resolve().parent / "stops.py"), "exec"), {"__file__": str(pathlib.Path(__file__).resolve()), "__name__": "__main__"})
