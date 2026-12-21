// Run as src/pr156-astra-1801.test.js in a scratch copy of the head backend
// with shared built and Postgres running. npx vitest run src/pr156-astra-1801.test.js
// Redirect only the sequence name to avoid moving the shared allocator.
import { randomUUID } from 'node:crypto';
import { Client, Pool } from 'pg';
import { expect, it } from 'vitest';
import { isolatedDatabase } from './test-db.js';
import { readConfig } from './config.js';
import { transact, lockCallKey, lockNoticeKey } from './db.js';

it('keeps the first suite distinct after a full rotation', {timeout:30000}, async () => {
  const url = new URL(readConfig().DATABASE_URL);
  url.pathname = '/yaarian_t009_test';
  const creator = new Client({connectionString:url.href});
  await creator.connect();
  const name = 'public.astra156_' + randomUUID().replaceAll('-','');
  const query = Pool.prototype.query;
  const suites = [];
  let racing = true;
  try {
    await creator.query('BEGIN');
    await creator.query('CREATE SEQUENCE ' + name + ' START WITH 1999');
    Pool.prototype.query = function(sql, ...args) {
      if (typeof sql !== 'string' || !sql.includes('public.suite_lock_seq_block'))
        return query.call(this, sql, ...args);
      const result = query.call(this, sql.replaceAll('public.suite_lock_seq_block',name), ...args);
      if (racing && sql.startsWith('CREATE SEQUENCE')) {
        racing = false;
        setTimeout(() => creator.query('COMMIT'), 100);
        result.catch(e => console.log('concurrent create', e.code));
      }
      return result;
    };
    async function open() {
      const suite = await isolatedDatabase();
      suites.push(suite);
      const { rows } = await suite.pool.query(`INSERT INTO accounts(id,handle,terms_version,declared_adult)
        VALUES ('a','usera','2026-12-16',true), ('b','userb','2026-12-16',true) RETURNING lock_seq`);
      return rows.map(r => r.lock_seq).sort((a,b)=>a-b);
    }
    const a = await open();
    await transact(suites[0].pool, async db => {
      await lockCallKey(db,['a','b'],'exclusive');
      await lockNoticeKey(db,['a','b']);
      await db.query('SELECT pg_advisory_xact_lock(1999999999, -2000000000), pg_advisory_xact_lock(-1999999999, 2000000000)');
    });
    // Consume exactly the sequence values 1999 short-lived intermediate suites would take.
    await creator.query("SELECT nextval('" + name + "') FROM generate_series(1,1999)");
    const b = await open();
    const acquired = await transact(suites[0].pool, async holder => {
      await holder.query('SELECT pg_advisory_xact_lock($1,$2)',a);
      return (await suites[1].pool.query('SELECT pg_try_advisory_xact_lock($1,$2) ok',b)).rows[0].ok;
    });
    console.log({a,b,acquired});
    expect({overlap:a.filter(k => b.includes(k)), acquired}).toEqual({overlap:[], acquired:true});
  } finally {
    Pool.prototype.query = query;
    await Promise.all(suites.map(s => s.close()));
    await creator.query('ROLLBACK');
    await creator.query('DROP SEQUENCE IF EXISTS ' + name);
    await creator.end();
  }
});
