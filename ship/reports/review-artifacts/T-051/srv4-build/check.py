import json
import os
from pathlib import Path
import subprocess
import sys

scratch = Path(__file__).resolve().parent
root = scratch.parents[1]
backend = root / "projects/yaarian/services/backend"
os.chdir(backend)
os.environ.update(
    TMPDIR=str(scratch), YAARIAN_TEST_DATABASE="yaarian_srv4_test",
    YAARIAN_DB_TESTS="1", DEPLOY_ENV="test", NODE_ENV="test",
)
for variable in ("DATABASE_URL", "REDIS_URL"):
    os.environ.pop(variable, None)

def run(name, command, cwd=backend):
    log = scratch / (name + ".log")
    with log.open("w") as output:
        result = subprocess.run(command, cwd=cwd, stdout=output, stderr=subprocess.STDOUT, timeout=65)
    print(name, result.returncode, flush=True)
    return result.returncode

vitest = ["node", "../../node_modules/vitest/vitest.mjs", "run", "--maxWorkers=1", "--no-cache", "--no-fsModuleCache"]
drop = ["node", "--import", "tsx", "--input-type=module", "-e", """
import { Pool } from 'pg';
import { readConfig } from './src/config.ts';
const url = new URL(readConfig().DATABASE_URL);
if (url.hostname !== '127.0.0.1') throw new Error('expected loopback Postgres');
url.pathname = '/postgres';
const pool = new Pool({ connectionString: url.href, connectionTimeoutMillis: 2500 });
try { await pool.query('DROP DATABASE IF EXISTS yaarian_srv4_test'); }
finally { await pool.end(); }
"""]

def plant_fault(finding, source, test, title, before, after, expected):
    path = backend / "src" / (source + ".ts")
    original = path.read_bytes()
    text = original.decode()
    assert text.count(before) == 1, finding
    mark = scratch / ("fault-" + finding + ".loaded")
    mark.write_text("")
    marker = f'import {{ appendFileSync as recordSrv4Fault }} from "node:fs";\nrecordSrv4Fault({json.dumps(str(mark))}, "{finding} loaded\\n");\n'
    try:
        path.write_text(marker + text.replace(before, after))
        name = "fault-" + finding
        assert run(name, vitest + ["src/" + test + ".test.ts", "-t", title]) == 1
        assert mark.read_text() == finding + " loaded\n", finding
        output = (scratch / (name + ".log")).read_text()
        assert expected in output and "AssertionError" in output, finding
    finally:
        path.write_bytes(original)
        assert path.read_bytes() == original, finding

def faults():
    plant_fault("591", "app", "app", "591:",
                "      if (closing) return;\n      timer = setInterval",
                "      timer = setInterval", "actually been called 3 times")
    plant_fault("590", "lock-sites", "lock-sites", "590:",
                ' || (ERASURE_READ_ONLY.has(file) && /\\bINSERT\\b/i.test(remaining))',
                "", "3 failed | 66 skipped")
    plant_fault("570-580", "lock-sites", "lock-sites", "570/580:",
                'note: "Only the reading that keeps SQL comments found this hit, so put notes in a // comment outside the SQL."',
                'note: ""', "3 failed | 66 skipped")
    plant_fault("571", "index-shutdown.test", "index-shutdown", "571:",
                """return await Promise.race([work(controller.signal), pause(SETUP_LIMIT_MS, undefined,
          { signal: controller.signal, ref: false }).then(() => { throw new Error(`${step} timed out: ${out}`); })]);""",
                "return await work(controller.signal);", "2 failed | 4 skipped")
    plant_fault("582", "index-shutdown.test", "index-shutdown", "582:",
                "        proxy?.end();", "        if (canWaitForChild) proxy?.end();", "proxy close failed")

if __name__ == "__main__":
    stage = sys.argv[1]
    try:
        if stage == "red":
            for name, path, extra in [
                ("app", "app.test.ts", ["-t", "591:"]),
                ("lock", "lock-sites.test.ts", ["-t", "590:|570/580:"]),
                ("shutdown", "index-shutdown.test.ts", ["-t", "DB falls silent|571:|582:"]),
            ]:
                assert run("red-" + name, vitest + ["src/" + path, *extra]) == 1
        elif stage in ("green", "verify"):
            assert run("green", vitest + ["src/app.test.ts", "src/lock-sites.test.ts", "src/index-shutdown.test.ts"]) == 0
            if stage == "verify":
                faults()
                for check in ("typecheck", "lint"):
                    assert run(check, ["npm", "run", check], cwd=backend.parents[1]) == 0
        else:
            raise ValueError(stage)
    finally:
        assert run(stage + "-drop", drop) == 0
