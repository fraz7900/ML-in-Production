// From projects/yaarian/services/backend, run each mode separately:
// MODE=mutant ../../node_modules/.bin/vitest run src/pr141-opus-1221-1223.test.ts -t 1221 --reporter=verbose --config /absolute/path/pr146-astra-repro.mjs
// mutant => 500. foreign => same mutant passes with a different suite's waiter.
// isolation => failing assertion on the actual helper before sending any local GET.
// miss => late first poll, holder still checked out on failure (rescue for cleanup).
// slowbase => 503 with 900 ms added after the old sleep. All transforms are in memory.
import { execFileSync } from 'node:child_process';
const mode = process.env.MODE;
function edit(s, from, to) {
  if (!s.includes(from)) throw Error('Missing anchor ' + from);
  return s.replace(from, to);
}
export default { test: { fsModuleCache: false }, plugins: [{ name: 'review146', enforce: 'pre', transform(s, id) {
  if (id.endsWith('/consent/v3.ts') && ['mutant','foreign'].includes(mode)) {
    const start = s.indexOf('async function readReply(');
    const end = s.indexOf('\n}', start);
    let fn = s.slice(start,end);
    fn = edit(fn, 'const rows = await loadOrderedConsent', `
      const warmedUp = await warmedUpNow(db, request.friendship, services);
      console.log('pre-lock warm-up', warmedUp);
      const rows = await loadOrderedConsent`);
    fn = edit(fn, 'return OrderedConsentReply.parse', `
      const {mine, friend} = await bothToggles(db, request.scope);
      console.log('post-lock mine', mine);
      return OrderedConsentReply.parse`);
    return s.slice(0,start) + edit(fn, 'await ownState(db, services, request)',
      '{friendshipId: request.scope.friendshipId, mine, mutual: mine && friend, warmedUp}') + s.slice(end);
  }
  if (!id.endsWith('/pr141-opus-1221-1223.test.ts')) return;
  if (mode === 'slowbase') {
    const base = execFileSync('git',['show','f05307952ec22839403d2fdac498e67a2ff41f68:projects/yaarian/services/backend/src/pr141-opus-1221-1223.test.ts'],{encoding:'utf8'});
    return edit(base,'await sleep(300);','await sleep(300); await sleep(900);');
  }
  if (mode === 'miss') {
    // Exclude unrelated sessions during the missed-event cleanup probe.
    s = edit(s, "AND wait_event_type", "AND application_name=current_setting('application_name') AND wait_event_type");
    s = edit(s, 'afterAll(async () => { await app', `
      let rescue;
      afterAll(async () => {
        const result = await suite.pool.query("SELECT count(*) FROM pg_stat_activity WHERE application_name=current_setting('application_name') AND state='idle in transaction'");
        console.log('idle transactions at teardown', result.rows);
        await rescue?.();
        await app`);
    s = edit(s, "await suite?.close();", 'await suite?.close(); expect(result.rows[0].count).toBe("0");');
    return edit(s,'await vi.waitFor(async () => { expect(await ownerLockWaiters())',`
      rescue = async () => { hold.release(); await hold.tx; await pending; };
      await sleep(1300);
      await vi.waitFor(async () => { expect(await ownerLockWaiters())`);
  }
  if (!['foreign','isolation'].includes(mode)) return;
  return edit(s, 'const f = await friends(false, 4);', `
    const other = await isolatedDatabase();
    const locker = await other.pool.connect();
    await locker.query('BEGIN');
    await locker.query('LOCK TABLE consent_owners IN ACCESS EXCLUSIVE MODE');
    const blocked = other.pool.query('SELECT 1 FROM consent_owners FOR UPDATE');
    try {
      await vi.waitFor(async () => {
        const q = await suite.pool.query("SELECT wait_event FROM pg_stat_activity WHERE application_name = $1 AND wait_event_type = 'Lock'", [other.redisPrefix]);
        expect(q.rowCount).toBe(1);
      });
      console.log('count before local GET', await ownerLockWaiters());
      if (${mode === 'isolation'}) expect(await ownerLockWaiters()).toBe(0);
      const f = await friends(false, 4);`).replace(
        'expect(reply.offer).toMatchObject({ mine: true, warmedUp: true });',`
      expect(reply.offer).toMatchObject({ mine: true, warmedUp: true });
    } finally {
      await locker.query('ROLLBACK');
      locker.release();
      await blocked;
      await other.close();
    }`);
}}] };

