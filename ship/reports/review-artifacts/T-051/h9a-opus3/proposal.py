"""Proposed tests for F-T-051-927 and 928, tried with and without the faults they should catch. Under the lock, from the root."""
from concurrent.futures import ThreadPoolExecutor
import os
from pathlib import Path
import re
from shutil import copy2, copytree, ignore_patterns
import subprocess

ROOT = Path("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus")
BACKEND = ROOT / "projects/yaarian/services/backend"
HERE = ROOT / "data/h9a-opus3/proposals"
WAITING, TEST = "src/staff/waiting.ts", "src/staff/waiting-process.test.ts"
IMPORTS = ('import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";',
           'import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";')
# 927: the start with a stderr of its own says line_not_written only if NO_CHILD really loaded the modules and looked.
LOADED = ("expect(await command(t.url, { stdout: pipe.writer })).toEqual(UNWRITTEN);",
          "expect(await command(t.url, { stdout: pipe.writer })).toEqual(UNWRITTEN);\n"
          "      expect(await command(t.url, { stdout: pipe.writer, loader: NO_CHILD })).toEqual(UNWRITTEN);")
# 928: a file with room gets the whole line, and the exit code of the answer.
BEFORE = '  it("F-T-051-862: started without the ending'
WHOLE = (BEFORE, '''  it("F-T-051-928: a file with room gets the whole line and the answer's own exit code", async () => {
    const dir = await mkdtemp(join(tmpdir(), "waiting-"));
    const file = openSync(join(dir, "out"), "a");
    const [a, b] = [await t.account(), await t.account()];
    await t.report(a, b, { category: "self_harm" });
    try {
      expect(await command(t.url, { stdout: file })).toEqual({ code: 1, out: "", err: "", hung: false });
      expect(await readFile(join(dir, "out"), "utf8"))
        .toBe("urgent_unopened=1 oldest_hours=1 about_reader=0 result=waiting\\n");
    } finally {
      closeSync(file);
      await rm(dir, { recursive: true });
    }
  }, 30_000);

''' + BEFORE)
CASES = {
    "927-928-no-fault": None,
    "927-modules-missing": (TEST, 'name.replace(/js$/, "ts")', 'name.replace(/js$/, "missing")'),
    "928-always-0": (WAITING, "? process.exit(code) : notWritten();", "? process.exit(0) : notWritten();"),
    "928-always-2": (WAITING, "if (fstatSync(1).isFile()) return writtenWhole(`${text}\\n`) ? process.exit(code) : notWritten();",
                     "if (fstatSync(1).isFile()) { writtenWhole(`${text}\\n`); return notWritten(); }"),
}


def one(item: tuple[str, tuple[str, str, str] | None]) -> str:
    name, fault = item
    copy = HERE / name
    copytree(BACKEND / "src", copy / "src", ignore=ignore_patterns("data"))
    copytree(BACKEND / "migrations", copy / "migrations")
    for plain in ("package.json", "vitest.config.ts"):
        copy2(BACKEND / plain, copy / plain)
    (copy / "node_modules").symlink_to(ROOT / "projects/yaarian/node_modules")
    for file, old, new in [(TEST, *IMPORTS), (TEST, *LOADED), (TEST, *WHOLE), *([fault] if fault else [])]:
        text = (copy / file).read_text()
        assert text.count(old) == 1, (name, old)
        (copy / file).write_text(text.replace(old, new))
    env = {**os.environ, "NO_COLOR": "1", "DEPLOY_ENV": "test", "YAARIAN_DB_TESTS": "1",
           "YAARIAN_TEST_DATABASE": "yaarian_t051h9a_o3_test",
           "DATABASE_URL": "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian"}  # pragma: allowlist secret
    done = subprocess.run([str(ROOT / "projects/yaarian/node_modules/.bin/vitest"), "run", "--maxWorkers", "1",
                           "--reporter=verbose", TEST, "-t", "a full pipe|a file with room"],
                          cwd=copy, env=env, capture_output=True, text=True, timeout=120)
    (HERE / f"{name}.log").write_text(done.stdout + done.stderr)
    return f"{name}: exit={done.returncode}\n" + "\n".join(
        line[:200] for line in done.stdout.splitlines() if re.match(r"^ +(×|✓|Tests )", line))


HERE.mkdir(exist_ok=True)
with ThreadPoolExecutor(2) as pool:
    for result in pool.map(one, CASES.items()):
        print(result, flush=True)
