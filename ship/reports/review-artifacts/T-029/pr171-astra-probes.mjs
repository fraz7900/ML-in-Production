// From projects/yaarian/services/backend, PROBE=... ../../node_modules/.bin/vitest run src/<name>.test.ts --config ../../../../data/pr171-probes.mjs -t ...
// Transform test inputs in memory only. Set BASE_JOIN=1 to run the base join implementation.
import {execFileSync} from 'node:child_process';
const probe = process.env.PROBE;
const keys = 'await lockPairKeys(db, [parties.caller, parties.callee], "shared", limit);';
const row = 'await db.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [locked.room_name]);';
const limit = '\n    await limit();\n    ';
function replace(src, from, to) {
  if (!src.includes(from)) throw new Error('missing anchor ' + from);
  console.log('review probe', probe, 'matched');
  return src.replace(from, () => to);
}
export default {test:{fsModuleCache:false},cacheDir:process.env.REVIEW_CACHE,plugins:[{name:'pr171-'+probe+process.env.BASE_JOIN,enforce:'pre', transform(src,id) {
  if (id.endsWith('/rooms/join-check.ts')) {
    if (process.env.BASE_JOIN) {
      console.log('using base join');
      return execFileSync('git',['show','b37e3d01:projects/yaarian/services/backend/src/rooms/join-check.ts'],{encoding:'utf8'});
    }
    if (probe==='drop') return replace(src,keys,'');
    if (probe==='reverse') return replace(src,keys+limit+row,row+limit+keys);
    if (probe==='budget') return replace(src,keys+limit+row,keys+'\n    '+row);
  }
  if (id.endsWith('/rooms/media.ts') && probe==='sender') return replace(src,"if (!live) return \"refused\";",'');
  if (id.endsWith('/calls/routes.ts')) {
    if (probe==='noCall') return replace(src,"'accepted')) FOR UPDATE\"", "'accepted'))\"");
    if (probe==='noReenter') return replace(src,'await lockPairKeys(db, [initial.caller, initial.callee], "shared");','');
  }
  if (id.endsWith('/lock-sites.ts') && probe==='noWalk') return replace(src,'const callee = byName.get(name);','const callee = undefined;');
  if (id.endsWith('/rooms-s4.test.ts') && probe==='status') {
    const marker = '    it("a FOR UPDATE probe on both account rows';
    return replace(src,marker,`
    it("status change committed during participant wait", async () => {
      const { f, callId } = await pair();
      await firstMint(callId, f);
      const eventId = await storeJoin(callId, f);
      const [joiner, tableHolder] = [s.role("joiner"), s.role("tableholder")];
      const gate = await parkAfterPrelock(tableHolder);
      const joining = await s.park(joiner, () => processInboxEvent(services(joiner), eventId), tableHolder);
      try {
        const result = await suite.pool.query("UPDATE accounts SET status='suspended' WHERE id=$1 RETURNING status",[f.accountId]);
        expect(result.rows).toEqual([{status:"suspended"}]);
        expect(joining.done).toBe(false);
      } finally { await gate.release(); }
      expect(await joining.promise).toBe("denied");
    });
`+marker);
  }
}}]};
