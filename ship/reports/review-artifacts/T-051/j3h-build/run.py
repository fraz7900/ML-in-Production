import json
import os
from pathlib import Path
import subprocess
import sys

directory = Path(__file__).resolve().parent
backend = directory.parent.parent / "projects/yaarian/services/backend"
stop = "stop-shutdown.test.ts"
index = "index-shutdown.test.ts"
fallback = "setTimeout(() => process.exit(code), 2_000).unref();"

cases = {
    "old-order": ("lock-sites.ts", "", "", "lock-sites.test.ts", "530:", False, False),
    "failed-close-zero": ("index.ts", "\n      exit(1);", "\n      exit(0);", index, "531:", True, False),
    "listen-late": ("delivery.ts", "await revocations.listen();",
                    "await new Promise(r => setTimeout(r, 5_100)); await revocations.listen();",
                    stop, "463:", False, True),
    "double-channel": ("auth/revocations.ts", "LISTEN ${this.also.channel}", "LISTEN yaarian_session_revocation",
                       stop, "463:", False, False),
    "closed-socket-kept": ("app.ts", 'socket.once("close", () => upgraded.delete(socket));', "",
                           "upgrade.test.ts", "471:", False, False),
    "answer-never-begins": (stop, '"x".repeat(4 * 1024 * 1024)', "new Promise(() => {})",
                            stop, "481/451", False, False),
    "fallback-five": ("index.ts", fallback, fallback.replace("2_000", "5_000"),
                      index, "DB falls silent", True, False),
    "no-fallback": ("index.ts", fallback, "", index, "DB falls silent", True, False),
    "healthy-close-slow": ("app.ts", "await notice.close();",
                           "await new Promise(r => setTimeout(r, 2_100)); await notice.close();",
                           index, "healthy SIGTERM", True, True),
}

failed = False
for name in sys.argv[1:] or cases:
    file, before, after, test, title, child, green = cases[name]
    mark = directory / (name + ".loaded")
    mark.write_text("")
    env = dict(os.environ, YAARIAN_TEST_DATABASE="yaarian_j3h_test",
               J3H_FAULT=json.dumps(dict(name=name, file=file, **{"from": before, "to": after},
                                         child=child, mark=str(mark))))
    log = directory / (name + ".log")
    with log.open("w") as output:
        result = subprocess.run(
            ["npm", "test", "--", "--config", str(directory / "vitest.config.mjs"),
             "src/" + test, "-t", title, "--maxWorkers=1"],
            cwd=backend, env=env, stdout=output, stderr=subprocess.STDOUT, timeout=90,
        )
    loaded = name in mark.read_text().splitlines()
    text = log.read_text()
    passed = result.returncode == 0
    test_ran = "Tests  1 passed" in text if green else "Tests  1 failed" in text or "Tests  8 failed" in text
    ok = loaded and passed == green and test_ran
    print(f"{name}: {'green' if passed else 'red'}, loaded={loaded}, expected={ok}", flush=True)
    failed |= not ok
raise SystemExit(failed)
