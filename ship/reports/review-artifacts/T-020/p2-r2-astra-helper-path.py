"""Run from repo root with python3 -B. Only Bash builtins and doubles are available to the helper."""
from pathlib import Path
import subprocess
import unittest

SCRIPT = "projects/yaarian/apps/mobile/scripts/two-phone-run.sh"
STUBS = r"""
exec 3>&1
adb() {
  echo "TRACE $*" >&3
  case "$3" in
    get-state) echo device ;;
    reverse)
      if [[ $FAULT == reverse && $2 == fakeB && $4 == tcp:7881 ]]; then return 1; fi
      if [[ $4 == --list ]]; then
        echo "Usb tcp:9191 tcp:9191"
        for port in 3000 7880 7881 8081; do echo "Usb tcp:$port tcp:$port"; done
      fi ;;
  esac
}
node() { if [[ $FAULT == node ]]; then return 42; fi; echo v24.0.0; }
docker() { return 0; }
curl() { [[ $FAULT != offline ]]; }
source "$0"
"""

def invoke(*args, fault="", **env):
    result = subprocess.run(
        ["/bin/bash", "-c", STUBS, SCRIPT, *args, "fakeA", "fakeB"],
        env=dict(PATH="/usr/bin:/bin", JAVA_HOME="/usr", ANDROID_HOME="/usr", FAULT=fault, **env),
        capture_output=True, text=True, timeout=5,
    )
    log = result.stdout + result.stderr
    print(args, fault, env, "exit",result.returncode,log,flush=True)
    return result.returncode, [line for line in log.splitlines() if line.startswith("TRACE") and " reverse " in line]

class Review(unittest.TestCase):
    def test_controls(self):
        self.assertTrue(Path("/usr/bin/java").exists(), "fixture requires /usr/bin/java")
        self.assertEqual(invoke("--check-only"), (0, []))
        self.assertEqual(invoke(fault="offline"), (1, []))
        self.assertEqual(invoke(fault="reverse")[0], 1)
        status, trace = invoke(YAARIAN_LK_TCP="17881")
        self.assertEqual(status, 0)
        for phone in ("fakeA", "fakeB"):
            for port in (3000,7880,7881,8081):
                self.assertTrue(any(phone in line and line.endswith(f"tcp:{port} tcp:{17881 if port == 7881 else port}") for line in trace))

    def test_104(self):
        # Both phones also have a pre-existing 9191 reverse. It must survive.
        status, trace = invoke("--clear")
        self.assertEqual(status, 0)
        self.assertFalse(any("--remove-all" in line or "9191" in line for line in trace), trace)
        for phone in ("fakeA","fakeB"):
            for port in (3000,7880,7881,8081):
                self.assertIn(f"TRACE -s {phone} reverse --remove tcp:{port}",trace)

    def test_105(self):
        status, trace = invoke("--clear",fault="offline")
        self.assertEqual(status,0)
        self.assertTrue(trace)

    def test_107(self):
        self.assertNotEqual(invoke("--check-only",fault="node")[0],0)

    def test_110(self):
        # Two different services cannot share the phone's TCP 7881 listener.
        status, trace = invoke(YAARIAN_LK_PORT="7881", YAARIAN_LK_TCP="17881")
        self.assertNotEqual(status,0)
        self.assertFalse(trace)

if __name__ == "__main__":
    unittest.main()
