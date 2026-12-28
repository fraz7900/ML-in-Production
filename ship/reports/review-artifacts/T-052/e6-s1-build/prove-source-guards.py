"""Prove the data-only guard and both existing single-definition scans."""

import os
import subprocess
from pathlib import Path

scratch = Path(__file__).resolve().parent
backend = scratch.parents[1] / "projects/yaarian/services/backend"
erase = backend / "src/safety/erase"

cases = (
    ("executable-map", erase / "map.ts",
     '\nexport function plantedEnd() { return "removed_at IS NOT NULL OR closed_at IS NOT NULL"; }\n',
     ["src/safety/erase/map.test.ts"], "keeps the erasure map as plain data",
     ["Keep FunctionDeclaration out of the erasure map", "1 failed | 5 skipped"]),
    ("copied-condition", erase / "loop.ts",
     '\nexport const plantedEnd = "removed_at IS NOT NULL OR closed_at IS NOT NULL OR asked_at IS NOT NULL OR barred_at IS NOT NULL";\n',
     ["src/safety/erase/ended.test.ts", "src/safety/erase/f6b-hold.test.ts"],
     "only safety/erase/ended.ts combines|flags any copy",
     ["2 failed | 5 skipped", "flags any copy of the permanent-end condition",
      "only safety/erase/ended.ts combines", "safety/erase/loop.ts"]),
)

for tag, path, mutation, tests, pattern, diagnostics in cases:
    original = path.read_text()
    try:
        path.write_text(original + mutation)
        result = subprocess.run(
            ["../../node_modules/.bin/vitest", "run", "--no-fsModuleCache", "--maxWorkers=2",
             "--testNamePattern", pattern, *tests],
            cwd=backend, env={**os.environ, "YAARIAN_DB_TESTS": "0"},
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, check=False,
        )
        (scratch / f"{tag}.log").write_text(result.stdout)
        if result.returncode != 1 or any(message not in result.stdout for message in diagnostics):
            raise RuntimeError(f"{tag}: expected the planted condition to fail its scans; see {tag}.log")
        print(f"{tag}: " + " | ".join(diagnostics), flush=True)
    finally:
        path.write_text(original)
