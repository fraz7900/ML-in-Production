"""Control and faulty loader. Run from data/h9a-astra3 under lock b, with no other scratch mutation running."""
from pathlib import Path
import subprocess as sp
import os,json
import shutil
root=Path.cwd()
baseline=Path("../../projects/yaarian/services/backend/src/staff").resolve()
folder=root/"hook"
folder.mkdir()
shutil.copytree(baseline.parent,folder/"src",ignore=shutil.ignore_patterns("data","node_modules"))
for filename in ["node_modules","migrations","loader.mjs","package.json","vitest.config.ts"]:
    (folder/filename).symlink_to(root/filename)
(folder/"tsconfig.json").write_text((root/"tsconfig.json").read_text().replace("../../projects","../../../projects"))
os.chdir(folder)
env=dict(PATH=os.environ["PATH"],DATABASE_URL="postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian_t051h9a_a3_test",DEPLOY_ENV="test")
file=Path("src/staff/waiting-process.test.ts")
original=file.read_text()
assert original==(baseline/file.name).read_text()
assert Path("src/staff/waiting.ts").read_bytes()==(baseline/"waiting.ts").read_bytes()
hooks=json.loads(sp.check_output(["node","--input-type=module","-e","import {NO_CHILD} from './loader.mjs';console.log(JSON.stringify(NO_CHILD))"]))
for marker in ["ts","missing"]:
    changed=original.replace('name.replace(/js$/, "ts")','name.replace(/js$/, "'+marker+'")')
    assert (changed==original)==(marker=="ts")
    args=[arg.replace("%22ts%22","%22"+marker+"%22") for arg in hooks]
    run=sp.run(["node",*args,"src/staff/waiting.ts"],env=env,capture_output=True,timeout=14)
    print(marker,"unblocked",run.returncode,run.stdout,run.stderr,flush=True)
    if marker=="missing":
        try:
            file.write_text(changed)
            p=sp.run(["node_modules/.bin/vitest","run","--maxWorkers=2",str(file),"-t","877: a full pipe","--reporter=verbose"],env=dict(env,YAARIAN_TEST_DATABASE="yaarian_t051h9a_a3_test",YAARIAN_DB_TESTS="1",NO_COLOR="1"))
            print("missing module test exit",p.returncode,flush=True)
        finally:
            file.write_text(original)
        assert file.read_text()==original
        assert p.returncode!=0, "broken hook passed full-pipe test"

