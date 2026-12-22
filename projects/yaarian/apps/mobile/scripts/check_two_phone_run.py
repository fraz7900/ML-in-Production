"""Checks for docs/two-phone-run.md and scripts/two-phone-run.sh (T-020 phase 2 fix pass 1).

Run from anywhere with `python3 -B projects/yaarian/apps/mobile/scripts/check_two_phone_run.py`.
No network, no phones: adb, node, docker and curl are shell-function doubles. Adapted from the round-1
reviewer reproductions (F-T-020-101 to 110), plus a conflict case for F-T-020-104.
"""

import json
import re
import shlex
import subprocess
import unittest
from pathlib import Path

mobile = Path(__file__).resolve().parent.parent
root = mobile.parent.parent
SCRIPT = str(mobile / "scripts/two-phone-run.sh")
doc = (mobile / "docs/two-phone-run.md").read_text()
rows = {int(n): body for n, body in re.findall(r"^\| (\d+) \| (.*)$", doc, re.M)}
overall = next(line for line in doc.splitlines() if line.startswith("Overall"))

STUBS = r"""
exec 3>&1
LISTMODE=$LISTMODE
adb() {
  echo "TRACE $*" >&3
  case "$3" in
    get-state) if [[ $FAULT == gone && $2 == fakeB ]]; then return 1; fi; echo device ;;
    reverse)
      if [[ $FAULT == gone && $2 == fakeB ]]; then return 1; fi
      if [[ $FAULT == reverse && $2 == fakeB && $4 == tcp:7881 ]]; then return 1; fi
      if [[ $4 == --list ]]; then
        echo "Usb tcp:9191 tcp:9191"
        if [[ $LISTMODE == conflict ]]; then echo "Usb tcp:3000 tcp:3999"; fi
        if [[ $LISTMODE != other && $LISTMODE != conflict ]]; then
          for port in 3000 7880 7881 8081; do echo "Usb tcp:$port tcp:$port"; done
        fi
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
        capture_output=True,
        text=True,
        timeout=10,
    )
    log = result.stdout + result.stderr
    print(args, fault, env, "exit", result.returncode, log, flush=True)
    return result.returncode, [
        line for line in log.splitlines() if line.startswith("TRACE") and " reverse " in line
    ]


def writes(trace):
    return [line for line in trace if "--list" not in line]


class Helper(unittest.TestCase):
    def test_controls(self):
        self.assertTrue(Path("/usr/bin/java").exists(), "fixture requires /usr/bin/java")
        self.assertEqual(invoke("--check-only"), (0, []))
        self.assertEqual(invoke(fault="offline"), (1, []))
        self.assertEqual(invoke(fault="reverse", LISTMODE="other")[0], 1)
        status, trace = invoke(YAARIAN_LK_TCP="17881", LISTMODE="other")
        self.assertEqual(status, 0)
        for phone in ("fakeA", "fakeB"):
            for port in (3000, 7880, 7881, 8081):
                self.assertTrue(
                    any(
                        phone in line and line.endswith(f"tcp:{port} tcp:{17881 if port == 7881 else port}")
                        for line in trace
                    )
                )

    def test_104(self):
        status, trace = invoke("--clear")
        self.assertEqual(status, 0)
        self.assertFalse(any("--remove-all" in line or "9191" in line for line in writes(trace)), trace)
        for phone in ("fakeA", "fakeB"):
            for port in (3000, 7880, 7881, 8081):
                self.assertIn(f"TRACE -s {phone} reverse --remove tcp:{port}", trace)

    def test_104_conflict_refused(self):
        status, trace = invoke(LISTMODE="conflict")
        self.assertNotEqual(status, 0)
        self.assertEqual(writes(trace), [])

    def test_105(self):
        status, trace = invoke("--clear", fault="offline")
        self.assertEqual(status, 0)
        self.assertTrue(trace)
        status, trace = invoke("--clear", fault="gone")
        self.assertNotEqual(status, 0)
        self.assertTrue(any("fakeA" in line and "--remove" in line for line in trace))

    def test_107(self):
        self.assertNotEqual(invoke("--check-only", fault="node")[0], 0)

    def test_110(self):
        status, trace = invoke(YAARIAN_LK_PORT="7881", YAARIAN_LK_TCP="17881")
        self.assertNotEqual(status, 0)
        self.assertEqual(trace, [])
        self.assertNotEqual(invoke(YAARIAN_LK_PORT="abc")[0], 0)


class Runbook(unittest.TestCase):
    def test_101(self):
        criterion = rows[8] + " " + overall
        for requirement in ("TCP", "7881", r"both|each|A and B"):
            self.assertRegex(criterion, "(?i)" + requirement)
        self.assertNotRegex(doc, r"Audio path.*if known")

    def test_102(self):
        config = (root / "services/backend/src/config.ts").read_text()

        def threshold(key):
            return int(re.search(key + r": .*?default\((\d+)\)", config)[1])

        self.assertGreater(threshold("ROOM_CLEANUP_ALERT_ATTEMPTS"), 1)
        # F-T-020-201: the reviewer's exact assertion, attempts and age together.
        warn = 1 >= threshold("ROOM_CLEANUP_ALERT_ATTEMPTS") or 3 >= threshold(
            "ROOM_CLEANUP_ALERT_AGE_SECONDS"
        )
        self.assertFalse(warn)
        for n in (12, 13):
            with self.subTest(step=n):
                self.assertRegex(
                    rows[n],
                    r"(?i)ListRooms|room_cleanup\b|room probe|verify.*absence|confirm.*absen|room list",
                )
                self.assertRegex(rows[n], r"(?i)immediat|at once")

    def test_103(self):
        cmd = next(line for line in doc.splitlines() if "expo start " in line)
        args = shlex.split(cmd)
        host = (
            args[args.index("--host") + 1]
            if "--host" in args
            else "localhost"
            if "--localhost" in args
            else "lan"
        )
        self.assertEqual(host, "localhost")
        self.assertIn("--port", args)

    def test_106(self):
        common = (root / "packages/shared/src/common.ts").read_text()
        pattern = re.search(r"export const DisplayHandle =.*?\.regex\(/([^/]+)/", common, re.S)[1]
        examples = re.findall(r'phone [AB] = "([^"]+)"', doc)
        self.assertTrue(examples)
        self.assertEqual([x for x in examples if not re.fullmatch(pattern, x)], [])

    def test_108(self):
        if "ends cleanly" in rows[11]:
            self.assertRegex(
                rows[11] + rows[12], r"(?i)re-?dial|new call|fresh call|another call|call again|re-?establish"
            )
        self.assertRegex(rows[8] + rows[9], r"(?i)end (?:this|the|that|any|current)|hang up")

    def test_109(self):
        line = rows[14]
        args = shlex.split(re.search(r"docker compose [^\x60]+", line)[0])
        cwd = root if "cd ../.." in line or "from \x60projects/yaarian/\x60" in line else mobile
        self.assertTrue((cwd / args[args.index("-f") + 1]).is_file(), line)

    def test_111(self):
        self.assertNotRegex(doc, r"export (JAVA_HOME|ANDROID_HOME)=~")
        self.assertNotRegex(doc, r"(?i)Nothing is installed or downloaded")


class TwoPhoneCompose(unittest.TestCase):
    """Parse `docker compose ... --profile media config --format json` (no container starts)."""

    @staticmethod
    def _compose_config(*files):
        file_args = [arg for f in files for arg in ("-f", str(root / f))]
        cmd = ["docker", "compose", *file_args, "--profile", "media", "config", "--format", "json"]
        result = subprocess.run(cmd, capture_output=True, text=True, timeout=15, check=True)
        return json.loads(result.stdout)

    def _assert_loopback_ports(self, rendered):
        for name, svc in rendered["services"].items():
            for port in svc.get("ports", []):
                self.assertEqual(port.get("host_ip"), "127.0.0.1", f"{name}: {port}")

    def test_two_phone_override_config(self):
        rendered = self._compose_config("infra/docker-compose.yml", "infra/docker-compose.two-phone.yml")
        self._assert_loopback_ports(rendered)
        livekit = rendered["services"]["livekit"]
        cfg = json.loads(livekit["environment"]["LIVEKIT_CONFIG"])

        self.assertEqual(cfg["rtc"]["node_ip"], "127.0.0.1")
        self.assertIs(cfg["rtc"]["use_external_ip"], False)
        self.assertIs(cfg["rtc"]["force_tcp"], True)
        self.assertEqual(cfg["rtc"]["tcp_port"], 7881)
        self.assertIs(cfg["room"]["auto_create"], False)

        cmd = livekit["command"]
        self.assertIn("--dev", cmd)
        self.assertEqual(cmd[cmd.index("--bind") + 1], "0.0.0.0")
        self.assertEqual(cmd[cmd.index("--node-ip") + 1], "127.0.0.1")
        self.assertIn("--keys", cmd)
        self.assertEqual(livekit["deploy"]["resources"]["limits"]["cpus"], 2)
        self.assertEqual(livekit["deploy"]["resources"]["limits"]["memory"], "1073741824")

        ports = [(p["protocol"], p["target"], p["published"]) for p in livekit["ports"]]
        self.assertEqual(ports, [("tcp", 7880, "7880"), ("tcp", 7881, "7881")])

    def test_base_compose_unchanged(self):
        rendered = self._compose_config("infra/docker-compose.yml")
        self._assert_loopback_ports(rendered)
        livekit = rendered["services"]["livekit"]
        cfg = json.loads(livekit["environment"]["LIVEKIT_CONFIG"])

        self.assertIs(cfg["room"]["auto_create"], False)
        self.assertNotIn("rtc", cfg)
        self.assertNotIn("--node-ip", livekit["command"])

        ports = [(p["protocol"], p["target"], p["published"]) for p in livekit["ports"]]
        self.assertEqual(ports, [("tcp", 7880, "7880"), ("tcp", 7881, "7881"), ("udp", 7882, "7882")])


if __name__ == "__main__":
    unittest.main()
