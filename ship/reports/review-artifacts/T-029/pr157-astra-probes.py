"""Run with python3 from PR #157 worktree after npm ci and shared build.
Each command runs one test file. Remove scratch with agent-scratch-clean data/pr157-probes.
"""
import subprocess as sp
from pathlib import Path
root = Path.cwd()
d = root / 'data/pr157-probes'
d.mkdir(parents=True, exist_ok=True)
if not (d/'node_modules').exists():
    (d/'node_modules').symlink_to(root/'projects/yaarian/node_modules')

def make(name, rev, file, original, changed):
    out = d/name
    out.mkdir(exist_ok=True)
    tree = sp.check_output(['git','archive',rev,'projects/yaarian/services/backend','projects/yaarian/tsconfig.base.json'])
    sp.run(['tar','-x','--strip-components=2','-C',out],input=tree,check=True)
    target = out/'services/backend/src'/file
    src = target.read_text()
    assert src.count(original)==1
    target.write_text(src.replace(original,changed))
    pattern = 'releases a block' if file == 'test-db.test.ts' else 'P-deadlock'
    print(f"(cd {out}/services/backend && YAARIAN_DB_TESTS=1 {d}/node_modules/.bin/vitest run src/{file} -t '{pattern}')")

for name,rev in [('base','a6aa352'),('head','b9df518')]:
    def lease(case, mutation):
        make(name+'-'+case, rev, 'test-db.test.ts', '  const second = await open();', mutation)
    # F-T-029-1601. Model a second lease row owned by the second suite.
    # Only alter the SELECT result in this test. No public table writes.
    lease('duplicate', '''  const second = await open();
  const original = pool.query.bind(pool);
  Object.defineProperty(pool, "query", { configurable: true, value: new Proxy(original, {
    apply(target, self, args) {
      if (typeof args[0] === "string" && args[0].startsWith("SELECT block FROM public.suite_lock_block WHERE schema_name") && args[1][0] === second.redisPrefix) {
        args[0] += " UNION ALL SELECT (block % 2146) + 1 AS block FROM public.suite_lock_block WHERE schema_name = $1";
      }
      return Reflect.apply(target, self, args);
    }
  }) });''')
    # F-T-029-1602. Concurrent owner takes the free block, then closes
    # after the new suite has skipped it but before its assertion.
    lease('race', '''  const competitor = await open();
  await pool.query(`SELECT setval($1::regclass, (SELECT last_value FROM ${sequence}), false)`, [sequence]);
  const second = await open();
  const holders = await pool.query("SELECT block FROM public.suite_lock_block WHERE schema_name = $1", [competitor.redisPrefix]);
  console.log("live competitor held", holders.rows);
  await close(competitor);''')
    # Original 1881/1891 mutation, skipping an unclaimed candidate.
    lease('skip', '''  const skipped = (await pool.query("SELECT (nextval($1::regclass) % 2146 + 1)::int AS block", [sequence])).rows[0].block;
  const holders = async () => (await pool.query("SELECT block FROM public.suite_lock_block WHERE block = $1", [skipped])).rowCount;
  const before = await holders();
  const second = await open();
  const after = await holders();
  const actual = (await pool.query("SELECT block FROM public.suite_lock_block WHERE schema_name = $1", [second.redisPrefix])).rows[0].block;
  console.log({ skipped, before, after, actual });''')

# F-T-029-1603. Null job and two positive controls.
for label,body in [('noop','return;'),('error','throw Error("fixture");')]:
    make(label,'b9df518','consent-notice.test.ts','import { randomUUID }', '''import { vi } from "vitest";
vi.mock("./consent/notice.js",async importOriginal => ({
  ...await importOriginal<typeof import("./consent/notice.js")>(),
  runNoticeJob: async () => { '''+body+''' },
}));
import { randomUUID }''')
make('stale','b9df518','consent-notice.test.ts','    expect(rows[0]!.mutual,', '''    await suite.pool.query("UPDATE pair_notice SET announced_a = 0 WHERE friendship_id = $1",[f.id]);
    expect(rows[0]!.mutual,''')
