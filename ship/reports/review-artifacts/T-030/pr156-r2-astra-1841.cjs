// From services/backend (shared built), run node <this file>.
// Use a normal public lease, advancing only a scratch sequence to choose block 2002.
// The Vitest child has no patches. Its rotation test must pass while this suite is live.
process.env.NODE_ENV = "test";
const { createRequire } = require('node:module');
const { spawn } = require('node:child_process');
const here = process.cwd() + '/package.json';
const dep = createRequire(here);
const { isolatedDatabase } = dep('tsx/cjs/api').require('./src/test-db.ts', here);
const { newOpaqueId } = dep('@yaarian/shared');

(async () => {
  const fixture = await isolatedDatabase();
  const Pool = fixture.pool.constructor;
  const seq = fixture.redisPrefix + '.foreign_seq';
  let foreign, client;
  const query = Pool.prototype.query;
  try {
    await fixture.pool.query('CREATE SEQUENCE ' + seq + ' START 2001');
    Pool.prototype.query = function(sql, ...args) {
      return query.call(this, typeof sql === 'string' ? sql.replaceAll('public.suite_lock_seq_block',seq) : sql, ...args);
    };
    foreign = await isolatedDatabase();
    Pool.prototype.query = query;
    const {rows} = await foreign.pool.query(`INSERT INTO accounts(id,handle,terms_version,declared_adult)
      VALUES ($1,$1,'2026-12-16',true), ($2,$2,'2026-12-16',true) RETURNING lock_seq`,
      [newOpaqueId('acct'),newOpaqueId('acct')]);
    const pair = rows.map(r=>r.lock_seq).sort((a,b)=>a-b);
    const lease = await foreign.pool.query('SELECT block FROM public.suite_lock_block WHERE schema_name=$1',[foreign.redisPrefix]);
    console.log('public lease', lease.rows, 'pair', pair);
    if (lease.rows[0]?.block !== 2002) throw Error('Block 2002 occupied, retry after release');
    client = await foreign.pool.connect();
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1,$2)',pair);
    process.exitCode = await new Promise((resolve,reject) =>
      spawn('npx',['vitest','run','src/test-db.test.ts','-t','both allocator rotations'],{stdio:'inherit'})
        .once('error',reject).once('exit',code=>resolve(code ?? 1)));
  } finally {
    Pool.prototype.query = query;
    if (client) { await client.query('ROLLBACK'); client.release(); }
    await foreign?.close();
    await fixture.close();
  }
})().catch(e=>{console.error(e);process.exitCode=1});
