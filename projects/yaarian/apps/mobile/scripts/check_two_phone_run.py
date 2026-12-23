"""Checks for docs/two-phone-run.md and scripts/two-phone-run.sh (T-020 phase 2 fix pass 1).

Run from anywhere with `python3 -B projects/yaarian/apps/mobile/scripts/check_two_phone_run.py`.
No network, no phones. The `Helper` tests use shell-function doubles for adb, node, docker and curl. The
`TwoPhoneCompose` tests need a real Docker CLI with Docker Compose 2.24 or newer (the override uses
`!override`). They run `docker compose config` only (nothing starts) and are skipped with a message when
docker is missing. Those calls run without any YAARIAN_* or COMPOSE_* variable of the caller, so the
result does not depend on the shell.
Adapted from the round-1 reviewer reproductions (F-T-020-101 to 110), plus a conflict case for F-T-020-104.
"""

import json
import os
import re
import shlex
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

java = tempfile.TemporaryDirectory()  # fake JAVA_HOME: CI must not depend on a system java
(Path(java.name) / "bin").mkdir()
(Path(java.name) / "bin/java").touch(mode=0o755)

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
      if [[ $FAULT == reverse && $2 == fakeB && "$*" == *" tcp:7881 "* ]]; then return 1; fi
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
docker() {
  case "$*" in
    "ps "*)
      if [[ $FAULT == dockerdown ]]; then return 1; fi
      if [[ $FAULT != nolk && "$*" == *"com.docker.compose.project=yaarian-two-phone "* &&
        "$*" == *"com.docker.compose.service=livekit "* && "$*" == *"health=healthy"* ]]; then
        echo fakelk
        if [[ $FAULT == twoids ]]; then echo fakelk2; fi
      fi ;;
    "inspect "*Config.Env*" fakelk")
      if [[ $FAULT == noovr || $FAULT == nodeiponly ]]; then
        echo 'LIVEKIT_CONFIG={"room":{"auto_create":false}}'
      else printf '%s%s\n' 'LIVEKIT_CONFIG={"rtc":{"tcp_port":7881,"force_tcp":true,' \
        '"use_external_ip":false,"node_ip":"127.0.0.1"},"room":{"auto_create":false}}'; fi
      [[ $FAULT != envfail ]] ;;
    "inspect "*Config.Cmd*" fakelk")
      if [[ $FAULT == noovr || $FAULT == forceonly ]]; then echo '["--dev","--keys","devkey: secret"]'
      else echo '["--dev","--node-ip","127.0.0.1","--keys","devkey: secret"]'; fi
      [[ $FAULT != cmdfail ]] ;;
    "port fakelk")
      echo "7880/tcp -> 127.0.0.1:7880"
      if [[ $FAULT == allif ]]; then echo "7881/tcp -> 0.0.0.0:7881"
      else echo "7881/tcp -> 127.0.0.1:${YAARIAN_LK_TCP:-7881}"; fi
      if [[ $FAULT == udp ]]; then echo "7882/udp -> 127.0.0.1:7882"; fi
      [[ $FAULT != portfail ]] ;;
    *) return 1 ;;
  esac
}
curl() {
  [[ $FAULT != offline &&
    ! ($FAULT == nobackend && "$*" == */health) && ! ($FAULT == nosignal && "$*" == *:7880) ]]
}
source "$0"
"""


def invoke(*args, fault="", **env):
    result = subprocess.run(
        ["/bin/bash", "-c", STUBS, SCRIPT, *args, "fakeA", "fakeB"],
        env=dict(PATH="/usr/bin:/bin", JAVA_HOME=java.name, ANDROID_HOME="/usr", FAULT=fault, **env),
        capture_output=True,
        text=True,
        timeout=10,
    )
    log = result.stdout + result.stderr
    print(args, fault, env, "exit", result.returncode, log, flush=True)
    return result.returncode, [
        line for line in log.splitlines() if line.startswith("TRACE") and " reverse " in line
    ]


def invoke_logged(*args, fault=""):
    """Like invoke, but also returns the full log (needs the message, not only the reverse trace)."""
    result = subprocess.run(
        ["/bin/bash", "-c", STUBS, SCRIPT, *args, "fakeA", "fakeB"],
        env=dict(PATH="/usr/bin:/bin", JAVA_HOME=java.name, ANDROID_HOME="/usr", FAULT=fault),
        capture_output=True,
        text=True,
        timeout=10,
    )
    log = result.stdout + result.stderr
    return result.returncode, [x for x in log.splitlines() if x.startswith("TRACE") and " reverse " in x], log


def writes(trace):
    return [line for line in trace if "--list" not in line]


class Helper(unittest.TestCase):
    def test_controls(self):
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

    def test_322_missing_override_is_refused(self):
        # F-T-020-322 and 343: a running LiveKit without the whole override (either setting alone), none or
        # two LiveKit containers, or docker failing stops the helper before any adb write, and the message
        # names the override file.
        for fault in ("noovr", "nolk", "dockerdown", "forceonly", "nodeiponly", "twoids"):
            for args in (("--check-only",), ()):
                with self.subTest(fault=fault, args=args):
                    status, trace, log = invoke_logged(*args, fault=fault)
                    self.assertEqual(status, 1, log)
                    self.assertIn("infra/docker-compose.two-phone.yml", log)
                    self.assertEqual(trace, [])

    def test_322_override_present_is_accepted(self):
        status, trace, log = invoke_logged("--check-only")
        self.assertEqual(status, 0, log)
        self.assertIn("LiveKit runs with infra/docker-compose.two-phone.yml", log)

    def test_393_each_probe_fails_on_its_own(self):
        # F-T-020-384 and 393: each inspect, the port list and each HTTP probe fail the run by themselves,
        # even when they print plausible output; so does an extra or non-loopback publication.
        for fault in ("envfail", "cmdfail", "portfail", "udp", "allif", "nobackend", "nosignal"):
            for args in (("--check-only",), ()):
                with self.subTest(fault=fault, args=args):
                    status, trace, log = invoke_logged(*args, fault=fault)
                    self.assertEqual(status, 1, log)
                    self.assertEqual(trace, [])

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


BASE = "infra/docker-compose.yml"
OVERRIDE = "infra/docker-compose.two-phone.yml"
PROJECT = "yaarian-two-phone"


def compose_commands(text):
    """Every `docker compose ...` command in the text, as (argument list, position); comments dropped."""
    return [
        (shlex.split(m[0], comments=True), m.start()) for m in re.finditer(r"docker compose [^`\n]+", text)
    ]


class RunbookCommands(unittest.TestCase):
    """F-T-020-321, 324, 382 and 392: commands name their project; the override is used only in its own."""

    header = "\n".join(
        line.lstrip("# ") for line in (root / OVERRIDE).read_text().splitlines() if line.startswith("#")
    )
    sources = {"runbook": doc}

    def test_header_points_to_the_runbook(self):
        self.assertEqual(compose_commands(self.header), [])
        self.assertIn("docs/two-phone-run.md", self.header)

    @staticmethod
    def _files(args):
        return [args[i + 1] for i, arg in enumerate(args) if arg == "-f"]

    def _first(self, source, commands, own_project, verb, *flags):
        """Position of the first `<verb> ... livekit` command in the chosen project."""
        hits = [
            pos
            for args, pos in commands
            if (args[args.index("-p") + 1] == PROJECT) == own_project
            and verb in args
            and args[-1] == "livekit"
            and all(flag in args for flag in flags)
        ]
        self.assertTrue(hits, f"{source}: no {'two-phone' if own_project else 'shared'} `{verb} livekit`")
        return hits[0]

    def test_override_only_in_its_own_project(self):
        for source, text in self.sources.items():
            commands = compose_commands(text)
            self.assertTrue(commands, source)
            for args, _ in commands:
                with self.subTest(source=source, command=" ".join(args)):
                    self.assertIn("-p", args)
                    name = args[args.index("-p") + 1]
                    self.assertIn(name, ("yaarian", PROJECT))
                    self.assertEqual(self._files(args), [BASE, OVERRIDE] if name == PROJECT else [BASE])

    def test_sequence_swaps_only_livekit_and_reverses_it(self):
        for source, text in self.sources.items():
            commands = compose_commands(text)
            stop_shared = self._first(source, commands, False, "stop")
            start_two = self._first(source, commands, True, "up", "-d", "--no-deps")
            stop_two = self._first(source, commands, True, "stop")
            start_shared = self._first(source, commands, False, "start")
            self.assertLess(stop_shared, start_two, source)
            self.assertLess(start_two, stop_two, source)
            self.assertLess(stop_two, start_shared, source)

    def test_runbook_checks_the_override_in_section_b(self):
        section_b = doc[doc.index("## B.") : doc.index("## C.")]
        self.assertIn('"force_tcp":true', section_b)
        self.assertIn('"--node-ip","127.0.0.1"', section_b)
        self.assertRegex(section_b, r"BLOCKED")
        self.assertRegex(section_b, r"(?i)not verified")
        self.assertRegex(rows[14], r"(?i)not verified")


@unittest.skipUnless(
    shutil.which("docker"),
    "docker CLI not found on PATH: the compose render checks need Docker Compose 2.24 or newer",
)
class TwoPhoneCompose(unittest.TestCase):
    """Parse `docker compose ... --profile media config --format json` (no container starts)."""

    @staticmethod
    def _compose_config(*files, project=None, **env):
        file_args = [arg for f in files for arg in ("-f", str(root / f))]
        project_args = ["-p", project] if project else []
        cmd = [
            "docker",
            "compose",
            *project_args,
            *file_args,
            "--profile",
            "media",
            "config",
            "--format",
            "json",
        ]
        # Independent of the caller's shell: drop YAARIAN_* and COMPOSE_* variables, then add this call's own.
        clean = {k: v for k, v in os.environ.items() if not k.startswith(("YAARIAN_", "COMPOSE_"))}
        result = subprocess.run(
            cmd, capture_output=True, text=True, timeout=15, check=True, env={**clean, **env}
        )
        return json.loads(result.stdout)

    @staticmethod
    def _ports(service):
        return [(p["protocol"], p["target"], p["published"]) for p in service["ports"]]

    def _assert_loopback_ports(self, rendered):
        for name, svc in rendered["services"].items():
            for port in svc.get("ports", []):
                self.assertEqual(port.get("host_ip"), "127.0.0.1", f"{name}: {port}")

    def test_two_phone_override_config(self):
        rendered = self._compose_config(BASE, OVERRIDE)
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

        self.assertEqual(self._ports(livekit), [("tcp", 7880, "7880"), ("tcp", 7881, "7881")])

    def test_override_changes_only_the_node_ip_flag_and_livekit(self):
        # F-T-020-324: keys, image, health check, limits and profile stay those of the base file; F-T-020-321:
        # do the other services.
        base = self._compose_config(BASE)["services"]
        both = self._compose_config(BASE, OVERRIDE)["services"]
        cmd = list(both["livekit"]["command"])
        at = cmd.index("--node-ip")
        self.assertEqual(cmd[:at] + cmd[at + 2 :], base["livekit"]["command"])
        for key in ("image", "healthcheck", "deploy", "profiles"):
            self.assertEqual(both["livekit"][key], base["livekit"][key], key)
        for name in ("postgres", "redis"):
            self.assertEqual(both[name], base[name], name)

    def test_published_ports_follow_the_environment(self):
        # F-T-020-323 and O-5: the per-worktree ports from the README render and the TCP port follows them.
        env = {"YAARIAN_LK_PORT": "17880", "YAARIAN_LK_TCP": "17881", "YAARIAN_LK_UDP": "17882"}
        both = self._compose_config(BASE, OVERRIDE, **env)
        self._assert_loopback_ports(both)
        self.assertEqual(
            self._ports(both["services"]["livekit"]), [("tcp", 7880, "17880"), ("tcp", 7881, "17881")]
        )
        base = self._compose_config(BASE, **env)
        self.assertEqual(
            self._ports(base["services"]["livekit"]),
            [("tcp", 7880, "17880"), ("tcp", 7881, "17881"), ("udp", 7882, "17882")],
        )

    def test_385_expected_config_matches_the_override(self):
        # The helper and runbook compare the whole entry, so they must follow the override exactly.
        value = self._compose_config(BASE, OVERRIDE)["services"]["livekit"]["environment"]["LIVEKIT_CONFIG"]
        entry = f"'LIVEKIT_CONFIG={value}'"
        self.assertIn(entry, Path(SCRIPT).read_text())
        self.assertIn(entry, doc)

    def test_project_names(self):
        self.assertEqual(self._compose_config(BASE)["name"], "yaarian")
        self.assertEqual(self._compose_config(BASE, OVERRIDE, project=PROJECT)["name"], PROJECT)

    def test_base_compose_unchanged(self):
        rendered = self._compose_config(BASE)
        self._assert_loopback_ports(rendered)
        livekit = rendered["services"]["livekit"]
        cfg = json.loads(livekit["environment"]["LIVEKIT_CONFIG"])

        # F-T-020-324: the image is pinned to what the base file has today (change both together, on purpose).
        self.assertEqual(livekit["image"], "livekit/livekit-server:v1.14.1")
        self.assertIs(cfg["room"]["auto_create"], False)
        self.assertNotIn("rtc", cfg)
        self.assertNotIn("--node-ip", livekit["command"])

        self.assertEqual(
            self._ports(livekit), [("tcp", 7880, "7880"), ("tcp", 7881, "7881"), ("udp", 7882, "7882")]
        )


if __name__ == "__main__":
    unittest.main()
