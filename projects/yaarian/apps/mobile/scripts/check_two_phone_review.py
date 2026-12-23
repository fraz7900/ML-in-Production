"""Reproductions of the PR #167 round-1 review (F-T-020-381 to 392).

Run with `python3 -B projects/yaarian/apps/mobile/scripts/check_two_phone_review.py`; jest runs it in CI.
Copied from ship/reports/review-artifacts/T-020/pr167-astra-r1.py (paths, formatting and a temporary
JAVA_HOME). Real `docker compose config` only; all other docker, adb, node and curl calls are fake.
Changed with the fix: the adb double finds the port in any argument (`--no-rebind` moved it); 382 and 392
check that the header has no compose command at all; 383 runs the runbook's step 3 block, since replaying its
text cannot show a refusal.
"""

import json
import re
import shlex
import subprocess
import tempfile
import unittest
from pathlib import Path

root = Path(__file__).resolve().parents[3]
mobile = root / "apps/mobile"
script = str(mobile / "scripts/two-phone-run.sh")
doc = (mobile / "docs/two-phone-run.md").read_text()
header = (root / "infra/docker-compose.two-phone.yml").read_text().split("services:")[0]
project = "yaarian-two-phone"
java = tempfile.TemporaryDirectory()
(Path(java.name) / "bin").mkdir()
(Path(java.name) / "bin/java").touch(mode=0o755)
env = dict(PATH="/usr/bin:/bin", JAVA_HOME=java.name, ANDROID_HOME="/usr")


def render(own=False, name=None, **settings):
    args = ["docker", "compose"] + (["-p", name] if name else [])
    args += ["-f", "infra/docker-compose.yml"]
    if own:
        args += ["-f", "infra/docker-compose.two-phone.yml"]
    args += ["--profile", "media", "config", "--format", "json"]
    return json.loads(subprocess.check_output(args, cwd=root, env={**env, **settings}, timeout=15))


stubs = r"""
exec 3>&1
node(){ echo v24.0.0; }
curl(){ return 0; }
docker(){
 case "$*" in
   "ps "*) echo fakeid ;;
   *Config.Env*) printf '%s\n' "$CONFIG" ;;
   *Config.Cmd*) printf '%s%s\n' '["--dev","--bind","0.0.0.0","--node-ip","127.0.0.1",' \
                                 '"--keys","fake-key: fake-secret"]' ;;
   "port "*) printf '%s\n' "7880/tcp -> 127.0.0.1:7880" "7881/tcp -> 127.0.0.1:$PUBLISHED" ;;
   *) return 1 ;;
 esac
}
adb(){
 [[ $1 == -s && ( $2 == "fake A" || $2 == 'fake*B' ) ]] || return 1
 if [[ $3 == get-state ]]; then
   [[ $FAULT == zero ]] && return 1
   if [[ $2 != "fake A" ]]; then
     case "$FAULT" in
       one) return 1 ;;
       denied) echo unauthorized; return 0 ;;
       exit) echo device; return 1 ;;
     esac
   fi
   echo device
 elif [[ $4 == --list ]]; then
   printf '%s\n' "$LISTING"
 else
   printf 'WRITE %s\n' "$4" >&3
   if [[ $FAULT == partial && "$*" == *" tcp:7881 "* ]]; then return 1; fi
   if [[ $FAULT == interrupt && "$*" == *" tcp:7880 "* ]]; then kill -INT "$$"; fi
   if [[ $FAULT == race && $4 == --no-rebind ]]; then return 1; fi
 fi
}
case "$FAULT" in
 missing-*) PATH=/nonexistent; grep(){ /usr/bin/grep "$@"; }; unset -f "${FAULT#missing-}" ;;
esac
source "$0"
"""
cfg = (
    'LIVEKIT_CONFIG={"rtc":{"tcp_port":7881,"force_tcp":true,"use_external_ip":false,'
    '"node_ip":"127.0.0.1"},"room":{"auto_create":false}}'
)


def run(*args, fault="", listing="", config=cfg, published="7881", **changes):
    p = subprocess.run(
        ["/bin/bash", "-c", stubs, script, *args, "fake A", "fake*B"],
        env=dict(env, FAULT=fault, LISTING=listing, CONFIG=config, PUBLISHED=published, **changes),
        capture_output=True,
        text=True,
        timeout=8,
    )
    log = p.stdout + p.stderr
    writes = [line.strip() for line in log.splitlines() if line.startswith("WRITE")]
    return p.returncode, writes, log


class Review(unittest.TestCase):
    def test_controls(self):
        faults = ("zero", "one", "denied", "missing-adb", "missing-node", "missing-docker")
        for fault in (*faults, "missing-curl", "missing-grep"):
            self.assertEqual(run(fault=fault)[:2], (1, []), fault)
        rc, w, log = run()
        self.assertEqual((rc, len(w)), (0, 8), log)
        self.assertNotRegex(log, r"fake A|fake\*B|fake-key|fake-secret")
        for fault in ("partial", "interrupt"):
            rc, w, _ = run(fault=fault)
            self.assertNotEqual(rc, 0)
        for conf in (render(), render(True, project)):
            for service in conf["services"].values():
                for port in service["ports"]:
                    self.assertEqual(port["host_ip"], "127.0.0.1")

    def test_381(self):
        line = next(
            line
            for line in doc.splitlines()
            if line.startswith("docker compose ") and " up " in line and "postgres" in line
        )
        before = render(YAARIAN_PG_PORT="15432", YAARIAN_REDIS_PORT="16379")
        after = render()
        for key in ("postgres", "redis"):
            self.assertNotEqual(before["services"][key]["ports"], after["services"][key]["ports"])
        self.assertEqual(before["volumes"], after["volumes"])
        self.assertIn(
            "--no-recreate",
            shlex.split(line),
            "Shared stateful services can be reconciled on config/image drift",
        )

    def test_382(self):
        line = next(
            line for line in doc.splitlines() if "docker compose " in line and " stop livekit" in line
        )
        args = shlex.split(line[line.index("docker compose") :])
        name = args[args.index("-p") + 1] if "-p" in args else None
        shared = render(name=name, COMPOSE_PROJECT_NAME=project)
        own = render(True, project, COMPOSE_PROJECT_NAME=project)
        self.assertEqual(shared["name"], "yaarian")
        self.assertNotEqual(shared["name"], own["name"])
        self.assertNotIn("docker compose", header)

    def test_383(self):
        block = next(b for b in re.findall(r"```bash\n(.*?)```", doc, re.S) if "# 3. Stop" in b)
        fake = (
            "docker(){\n"
            ' if [[ "$*" == "ps -a -q --filter label=com.docker.compose.project=yaarian-two-phone" ]]; then\n'
            '   printf %s "$EXISTING"; return "$PS_EXIT"\n'
            " fi\n"
            ' echo "CHANGE $*"\n'
            "}\n"
        )

        def changes(existing, ps_exit="0"):
            p = subprocess.run(
                ["/bin/bash", "-c", fake + block],
                env=dict(env, EXISTING=existing, PS_EXIT=ps_exit),
                capture_output=True,
                text=True,
                timeout=8,
            )
            return [line for line in p.stdout.splitlines() if line.startswith("CHANGE")]

        self.assertEqual(changes("otherid"), [], "an existing two-phone project must be left alone")
        self.assertEqual(changes("", ps_exit="1"), [], "a failed state query must change nothing")
        free = changes("")
        self.assertEqual(len(free), 2, free)
        self.assertTrue(free[0].endswith("stop livekit"), free)
        self.assertTrue(free[1].endswith("up -d --no-deps livekit"), free)
        cleanup = next(line for line in doc.splitlines() if line.startswith("| 14 |"))
        self.assertIn("only if section B step 3 did not print REFUSED", cleanup)

    def test_384(self):
        lk = render(True, project, YAARIAN_LK_TCP="17881")["services"]["livekit"]
        actual = next(p["published"] for p in lk["ports"] if p["target"] == 7881)
        self.assertEqual(actual, "17881")
        for mode in (("--check-only",), ()):
            with self.subTest(mode=mode):
                config = "LIVEKIT_CONFIG=" + lk["environment"]["LIVEKIT_CONFIG"]
                rc, w, log = run(*mode, published=actual, config=config)
                self.assertEqual((rc, w), (1, []), log)

    def test_385(self):
        wrong = cfg.replace('"force_tcp":true', '"force_tcp":false') + '\nBACKUP_CONFIG={"force_tcp":true}'
        for mode in (("--check-only",), ()):
            with self.subTest(mode=mode):
                rc, w, log = run(*mode, config=wrong)
                self.assertEqual((rc, w), (1, []), log)

    def test_386(self):
        read = next(line for line in doc.splitlines() if line.startswith("read -rs"))
        probe = next(line for line in doc.splitlines() if "RoomServiceClient(" in line)
        read = read.replace(" A;", " LK_KEY;").replace(" B;", " LK_SECRET;")
        fake = "node(){ /bin/bash -c '[[ $LK_KEY == fakeKey && $LK_SECRET == fakeSecret ]]'; }\n"
        p = subprocess.run(
            ["/bin/bash", "-c", fake + read + "\n" + probe],
            env=env,
            input="fakeKey\nfakeSecret\n",
            text=True,
        )
        self.assertEqual(p.returncode, 0, "Probe child missing credentials")

    def test_387(self):
        rc, w, log = run(listing="Usb tcp:9191 tcp:3000")
        self.assertEqual((rc, len(w)), (0, 8), log)

    def test_388(self):
        # Another tool installed 7881 after --list. Only --no-rebind rejects the collision.
        rc, w, log = run(fault="race")
        self.assertEqual(rc, 1, log)

    def test_389(self):
        rc, w, log = run(fault="exit")
        self.assertEqual((rc, w), (1, []), log)

    def test_390(self):
        rc, w, log = run("--clear", listing="Usb tcp:7881 tcp:17881")
        self.assertNotEqual(rc, 0, log)

    def test_391(self):
        line = next(line for line in doc.splitlines() if line.startswith("read -rs"))
        p = subprocess.run(
            ["/bin/bash", "-c", line + "\n/bin/bash -c '[[ -z $A && -z $B ]]'"],
            env=dict(env, A="", B=""),
            input="fakeA\nfakeB\n",
            text=True,
        )
        self.assertEqual(p.returncode, 0, "Both ids inherited by children when A/B already exported")

    def test_392(self):
        # The header starts nothing: it has no compose command and points to the runbook.
        self.assertNotIn("docker compose", header)
        self.assertIn("docs/two-phone-run.md", header)


if __name__ == "__main__":
    unittest.main()
