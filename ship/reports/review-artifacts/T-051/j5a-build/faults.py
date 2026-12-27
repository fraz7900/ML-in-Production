from hashlib import sha256
from pathlib import Path
import os
import subprocess


artifacts = Path(__file__).resolve().parent
backend = artifacts.parents[1] / "projects/yaarian/services/backend"
integration = "src/j5a-together.test.ts"
scanner = "src/lock-sites.test.ts"
faults = [
    ("erase-not-started", "src/app.ts", "        eraseLoop?.start();", "        // fault: erase loop not started",
     integration, "", ("erase interval scheduled",)),
    ("erase-not-closed", "src/app.ts", "smallClean?.close(), eraseLoop?.close()", "smallClean?.close(), undefined",
     integration, "", ("to be called with arguments", "clear")),
    ("clean-warning-missing", "src/logging.ts", '  "small_clean_failed",\n', "",
     integration, "", ('"small_clean_failed"', "to include")),
    ("scanner-any-subquery", "src/lock-sites.ts",
     r'/\bEXISTS\s*\(\s*SELECT\s+1\s+FROM\s+account_erasures\s+WHERE\s+account_id\s*=\s*\$\d+\s*\)/gi',
     r'/\(\s*SELECT[^)]*\baccount_erasures\b[^)]*\)/gi',
     scanner, "522", ("refuses bio update with another subquery",)),
    ("scanner-small-clean-exception", "src/lock-sites.ts",
     "ERASURE_WRITE_SQL.test(text) && !/FOR",
     r'/\baccount_erasures\b/i.test(text.replace(ERASURE_EXISTS_READ, "")) && ERASURE_WRITE_SQL.test(text) && !/FOR',
     scanner, "522", ("refuses bio update in the small cleaner",)),
    ("scanner-no-remaining-check", "src/lock-sites.ts",
     r"return /\baccount_erasures\b/i.test(remaining) && ERASURE_WRITE_SQL.test(remaining);",
     "return remaining === text && ERASURE_WRITE_SQL.test(text);",
     scanner, "522", ("refuses deletion with the exact predicate",)),
]

results = []
for name, filename, anchor, replacement, test, test_name, expected in faults:
    source = backend / filename
    original = source.read_text()
    if original.count(anchor) != 1:
        raise RuntimeError(f"{name}: mutation anchor must occur exactly once")
    mutated = original.replace(anchor, replacement, 1)
    command = ["npm", "test", "--", "--fsModuleCache=false", "--maxWorkers=1", test]
    if test_name:
        command.extend(["-t", test_name])
    try:
        source.write_text(mutated)
        digest = sha256(source.read_bytes()).hexdigest()
        result = subprocess.run(command, cwd=backend,
                                env={**os.environ, "DEPLOY_ENV": "test", "YAARIAN_TEST_DATABASE": "yaarian_j5a_a_test"},
                                stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, timeout=50)
    finally:
        source.write_text(original)
    (artifacts / f"{name}.log").write_text(f"{' '.join(command)}\n{filename} {digest}\nexit {result.returncode}\n{result.stdout}")
    detected = result.returncode == 1 and all(word in result.stdout for word in expected)
    print(f"{name}: {'detected' if detected else 'unverified'}", flush=True)
    results.append(detected)

raise SystemExit(0 if all(results) else 1)
