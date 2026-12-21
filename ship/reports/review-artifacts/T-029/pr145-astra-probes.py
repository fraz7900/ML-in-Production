# From backend, in a scratch checkout, python3 this-file then run vitest on each generated src/pr145-astra-*.test.ts separately.
from pathlib import Path
s = Path('src/consent-s2a-locks.test.ts').read_text()
a = s.index('  describe.each')
b = s.index('    it("positive control')
code = s[:a] + '''  it("H-2081c cannot count a still blocked GET as committed", async () => {
      const kind = "v3Get";
''' + s[s.index('      const [idle, parked]',a):b].replace('      const request =', '''      const gate = s.role("gate");
      const held = await s.hold(gate, ownerRow(parked.id, parked.v));
      await new Promise(resolve => setTimeout(resolve, 250));
      const request =''').replace('      if (verdict.kind', '''      const pending = await s.blockedBackends(viewer, gate);
      await s.until("F timeout", async () => !(await s.blockedBackends(friend)).length);
      await held.release();
      if (verdict.kind''').replace('toEqual(twin);','toEqual(twin);\n      expect(pending).toHaveLength(0);') + '''
  it("legacy OFF must hold P exclusive and C shared", async () => {
    const { f, v, id } = await pair();
    const holder = s.role("holder"), friend = s.role("friend");
    await s.hold(holder, [tableLock("consents")]);
    await s.park(friend, legacyOff(friend,id,f),holder);
    const rows = await suite.pool.query(`
      SELECT l.mode, l.objid::bigint = k.hi AS pair
      FROM pg_locks l JOIN pg_stat_activity a USING(pid)
      CROSS JOIN (SELECT min(lock_seq) lo, max(lock_seq) hi FROM accounts WHERE id = ANY($1)) k
      WHERE a.application_name=$2 AND l.locktype='advisory' AND l.granted
      AND l.classid::bigint=k.lo AND l.objid::bigint IN (k.hi,4294967296-k.hi)
      ORDER BY pair`, [[f.accountId,v.accountId], friend.appName]);
    expect(rows.rows).toEqual([{mode:"ShareLock",pair:false},{mode:"ExclusiveLock",pair:true}]);
  });
});
'''
Path('src/pr145-astra-pair.test.ts').write_text(code)
s = Path('src/consent-off-locks.test.ts').read_text()
s = s.replace('await lockLiveCalls(db, id);', 'await db.query("SELECT 1"); // negative control, no call row lock')
Path('src/pr145-astra-ended.test.ts').write_text(s[:s.index('  it("takes')] + s[s.index('  it("locks no'):])
# Preserve the first case so the connection pool is warm. Change only the second helper invocation.
original = Path('src/consent-off-locks.test.ts').read_text()
Path('src/pr145-astra-ended.test.ts').write_text(original[:original.index('  it("locks no')] + s[s.index('  it("locks no'):])
original = Path('src/consent-s2a-locks.test.ts').read_text()
Path('src/pr145-astra-legacy.test.ts').write_text(original[:a] + '''
  it("legacy OFF still delays settings on the transitional FU", async () => {
    const p = await pair();
    const holder = s.role("holder"), friend = s.role("friend"), viewer = s.role("viewer");
    await s.hold(holder, [tableLock("consents")]);
    await s.park(friend, legacyOff(friend,p.id,p.f), holder);
    const r = requests.settings(p,viewer);
    expect((await s.observe(viewer,friend,r.send,r.committed)).kind).toBe("completed");
  });
});
''')
# At 6cd3367 the ended-call negative control can fail even with SELECT 1. The delta at 10b73e4 removes the race.
override = """
import { vi } from "vitest";
vi.mock("./db.js", async (get) => {
  const real = await get<typeof import("./db.js")>();
  return { ...real, lockCallKey: (db: Parameters<typeof real.lockCallKey>[0], ids: string[]) =>
    real.lockCallKey(db, ids, "exclusive") };
});
"""
Path('src/pr145-astra-mode.test.ts').write_text(override + original)
