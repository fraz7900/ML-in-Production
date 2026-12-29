"""The earlier faults of the one-time tests, against the new helper, one after the other. To be started behind the lock."""
import os
import subprocess

FAULTS = {
    "1923-consent-count-at-own-time": "counts all of dry-run at one time",
    "1924-late-chats-at-own-time": "judges every count of one report",
    "1924-late-requests-at-own-time": "judges every count of one report",
    "slow-start": "at one time",
}
for name, only in FAULTS.items():
    command = ["../../node_modules/.bin/vitest", "run", "--no-fsModuleCache", "--maxWorkers", "2", "--dir", "src",
               "--config", "data/t052-s6bn/faults.config.mjs", "safety/erase/report.test.ts", "-t", only]
    done = subprocess.run(command, capture_output=True, text=True, timeout=300, env={**os.environ, "FAULT": name})
    out = done.stdout + done.stderr
    keep = [line.strip() for line in out.splitlines()
            if line.strip().startswith(("Tests ", "AssertionError")) or "FAULT LOADED" in line]
    print(name, f"exit {done.returncode}", " | ".join(dict.fromkeys(keep)))
