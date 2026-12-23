"""PR #167 Opus delta review at 25b97645: failing reproductions (F-T-020-401, 402).
Run from the repo root: python3 -B data/pr167-opus-r4.py -v
The runbook's own step 3/4 block and step 14 commands run in bash against a stateful, fake docker. Nothing real is called.
"""
import re, subprocess, unittest
from pathlib import Path

root = next(p for p in Path(__file__).resolve().parents if (p / "projects/yaarian").is_dir())
doc = (root / "projects/yaarian/apps/mobile/docs/two-phone-run.md").read_text()
block = next(b for b in re.findall(r"```bash\n(.*?)```", doc, re.S) if "# 3. Stop" in b)
row14 = next(line for line in doc.splitlines() if line.startswith("| 14 |"))
cleanup = re.findall(r"`(docker compose [^`]+)`", row14)
two = "\n".join(c for c in cleanup if "-p yaarian-two-phone" in c)
restore = "\n".join(c for c in cleanup if "-p yaarian " in c)

# State: SHARED (running/stopped), OWN (id of the yaarian-two-phone container or empty).
# UPFAIL=1: `up` creates the container but cannot start it (busy host port). UPFAIL=2: image pull fails, nothing created.
FAKE = r"""
SHARED=running; OWN=""
docker(){
  case "$*" in
    "ps -a -q "*) printf '%s' "$OWN" ;;
    "compose -p yaarian "*" stop livekit") SHARED=stopped ;;
    "compose -p yaarian "*" start livekit") SHARED=running ;;
    "compose -p yaarian-two-phone "*" up -d --no-deps livekit")
      case "$UPFAIL" in 1) OWN=ours; return 1 ;; 2) return 1 ;; *) OWN=ours ;; esac ;;
    "compose -p yaarian-two-phone "*" stop livekit") : ;;
    "compose -p yaarian-two-phone "*" rm --force livekit") echo "REMOVED $OWN"; OWN="" ;;
    *) echo "UNEXPECTED $*" ;;
  esac
}
"""


def bash(text, upfail):
    p = subprocess.run(["/bin/bash", "-c", FAKE + text], env={"PATH": "/usr/bin:/bin", "UPFAIL": upfail},
                       capture_output=True, text=True, timeout=10)
    return p.stdout


class Delta(unittest.TestCase):
    def test_control_one_attempt_then_cleanup(self):
        for upfail in ("0", "1", "2"):
            out = bash(block + two + "\n" + restore + '\necho "END $SHARED [$OWN]"', upfail)
            self.assertNotIn("REFUSED", out)
            self.assertNotIn("UNEXPECTED", out)
            self.assertIn("END running []", out)

    def test_401_second_attempt_at_step_3_leaves_shared_livekit_stopped(self):
        # The failure rule allows two attempts per step. Attempt 1 leaves this run's own container: "0" = it started but
        # Pass 1 or 2 failed (unhealthy, wrong port), "1" = `up` failed on a busy port. Attempt 2 is REFUSED by that
        # container, and the runbook then says "stop here and do not do step 14".
        followed = "" if "do not do step 14" in doc else two + "\n" + restore
        for upfail in ("0", "1"):
            with self.subTest(upfail=upfail):
                out = bash(block + block + followed + '\necho "END $SHARED [$OWN]"', upfail)
                self.assertIn("REFUSED", out)
                self.assertIn("END running []", out, "shared LiveKit stays stopped, this run's container stays behind")

    def test_402_cleanup_only_removes_the_container_this_run_created(self):
        # Attempt 1 creates nothing (pull fails). Another run then legitimately starts its own container.
        out = bash(block + "OWN=other\n" + two, "2")
        self.assertNotIn("REFUSED", out)
        self.assertNotIn("REMOVED other", out, "step 14 removed a container of another run")


if __name__ == "__main__":
    unittest.main()
