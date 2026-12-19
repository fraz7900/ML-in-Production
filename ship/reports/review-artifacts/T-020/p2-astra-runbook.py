"""Run with python3 -B from repo root. Checklist contract tests, no network or phones."""
import re
import shlex
import unittest
from pathlib import Path

root = Path("projects/yaarian")
mobile = root / "apps/mobile"
doc = (mobile / "docs/two-phone-run.md").read_text()
rows = {int(n): body for n, body in re.findall(r"^\| (\d+) \| (.*)$", doc, re.M)}
overall = next(line for line in doc.splitlines() if line.startswith("Overall"))

class Review(unittest.TestCase):
    def test_101(self):
        # All fourteen rows pass. Both hear clear audio in 4 s. B has no selected-pair evidence.
        # Repeat with B on UDP. T-020 disallows PASS in either case.
        criterion = rows[8] + " " + overall
        for requirement in ("TCP", "7881", r"both|each|A and B"):
            self.assertRegex(criterion, "(?i)" + requirement)
        self.assertNotRegex(doc, r"Audio path.*if known")

    def test_102(self):
        # Failed room close after local disconnect. postponeCleanup incremented attempts once.
        config = (root / "services/backend/src/config.ts").read_text()
        def threshold(key):
            return int(re.search(key + r": .*?default\((\d+)\)", config)[1])
        warn = 1 >= threshold("ROOM_CLEANUP_ALERT_ATTEMPTS") or 3 >= threshold("ROOM_CLEANUP_ALERT_AGE_SECONDS")
        print(f"102 room still exists, attempts=1, age=3s, both UIs closed, both mics off, warning={warn}")
        self.assertFalse(warn)
        for n in (12,13):
            with self.subTest(step=n):
                self.assertRegex(rows[n], r"(?i)ListRooms|room_cleanup\b|room probe|verify.*absence|confirm.*absen|room list")
                self.assertRegex(rows[n], r"(?i)immediat|at once")

    def test_103(self):
        cmd = next(line for line in doc.splitlines() if "expo start " in line)
        args = shlex.split(cmd)
        # @expo/cli 58.1.26 build/src/start/resolveOptions.js:126-154, regular desktop.
        host = args[args.index("--host")+1] if "--host" in args else "localhost" if "--localhost" in args else "lan"
        print("103", cmd, "host mode", host)
        self.assertEqual(host,"localhost")

    def test_106(self):
        common = (root / "packages/shared/src/common.ts").read_text()
        pattern = re.search(r"export const DisplayHandle =.*?\.regex\(/([^/]+)/", common, re.S)[1]
        examples = re.findall(r'phone [AB] = "([^"]+)"',doc)
        self.assertEqual([x for x in examples if not re.fullmatch(pattern,x)],[])

    def test_108(self):
        # Exercise allowed clean termination in step 11. Step 12 needs another live call.
        if "ends cleanly" in rows[11]:
            self.assertRegex(rows[11] + rows[12], r"(?i)re-?dial|new call|fresh call|another call|call again|re-?establish")
        self.assertRegex(rows[8] + rows[9], r"(?i)end (?:this|the|that|any|current)|hang up")

    def test_109(self):
        # Last declared cwd is apps/mobile. Resolve the relative path without invoking Docker.
        line = rows[14]
        args = shlex.split(re.search(r"docker compose [^\x60]+", line)[0])
        cwd = root if "cd ../.." in line or "from \x60projects/yaarian/\x60" in line else mobile
        self.assertTrue((cwd / args[args.index("-f")+1]).is_file(), line)

if __name__ == "__main__":
    unittest.main()
