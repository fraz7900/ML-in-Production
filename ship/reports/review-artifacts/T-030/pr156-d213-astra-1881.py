# Run from the PR worktree with shared built and npm ci complete.
# python3 <this-script> then from each data/d213-release/<rev>/services/backend
# run npx vitest run src/test-db.test.ts -t 'releases a block' --silent=false --reporter=verbose
# Clean with agent-scratch-clean data/d213-release from the worktree root.
from pathlib import Path
import subprocess
root = Path.cwd()
d = root / 'data/d213-release'
d.mkdir(parents=True)
(d/'node_modules').symlink_to(root/'projects/yaarian/node_modules')
for rev in ('9d05bee', '913f256'):
    out = d/rev
    out.mkdir()
    tree = subprocess.check_output(['git','archive',rev,'projects/yaarian/services/backend','projects/yaarian/tsconfig.base.json'])
    subprocess.run(['tar','-x','--strip-components=2','-C',out],input=tree,check=True)
    f=out/'services/backend/src/test-db.test.ts'
    src=f.read_text()
    assert src.count('  const second = await open();')==1
    # Simulate skipping the released candidate once even though it is free.
    # Only the fixture sequence advances. Keep the actual assertions intact.
    table = '${leases}' if rev=='9d05bee' else 'public.suite_lock_block'
    probe = '''
  const skipped = (await pool.query("SELECT (nextval($1::regclass) % 2146 + 1)::int AS block", [sequence])).rows[0].block;
  const holders = async () => (await pool.query(`SELECT block FROM TABLE_NAME WHERE block = $1`, [skipped])).rowCount;
  const before = await holders();
  const second = await open();
  const after = await holders();
  const actual = (await pool.query(`SELECT block FROM TABLE_NAME WHERE schema_name = $1`, [second.redisPrefix])).rows[0].block;
  console.log({ skipped, before, after, actual });
'''.replace('TABLE_NAME',table)
    f.write_text(src.replace('  const second = await open();',probe))
