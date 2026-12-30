from pathlib import Path
import subprocess
import os
assert os.environ["YAARIAN_TEST_DATABASE"] == "yaarian_t051h9a_a3_test"
assert Path.cwd().name=="h9a-astra3"
entry=Path("src/staff/waiting.ts")
original=entry.read_text()
cases=[
 ("ignore-count","=== Buffer.byteLength(line)","> 0","899/893"),
 ("skip-file","if (fstatSync(1).isFile())","if (false)","899/893"),
 ("hang-close","await pool.end().catch(() => undefined);","await pool.end().then(() => new Promise(() => {}));","goodbye"),
 ("hard105","HARD_LIMIT_MS = 8_000","HARD_LIMIT_MS = 10_500","hard limit"),
 ("no-last-word","setTimeout(silent, LAST_WORD_LIMIT_MS);","","877: a full pipe"),
]
for name,old,new,pattern in cases:
    assert entry.read_text()==original and original.count(old)==1
    try:
        entry.write_text(original.replace(old,new))
        p=subprocess.run(["flock","-w","7000","/tmp/yaarian-tests-b.lock","node_modules/.bin/vitest","run","--maxWorkers=2","src/staff/waiting-process.test.ts","-t",pattern],stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
        Path(name+".log").write_text(p.stdout)
        print(name,p.returncode,[line for line in p.stdout.splitlines() if "FAIL " in line or "Tests " in line],flush=True)
    finally:
        entry.write_text(original)
assert entry.read_text()==original

