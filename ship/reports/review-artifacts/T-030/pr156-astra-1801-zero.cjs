// Run with node <path>/pr156-astra-1801-zero.cjs in services/backend with shared built.
// Requires local default yaarian_t009_test and the supplied Opus repro beside this file.
// Redirect only the allocator sequence to a private copy at its 2000th value.
const { createRequire } = require('node:module');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { join } = require('node:path');
const { Client, Pool } = createRequire(join(process.cwd(), 'package.json'))('pg');
if (process.env.ASTRA156_SEQ) {
  const query = Pool.prototype.query;
  Pool.prototype.query = function(sql,...args) {
    return query.call(this, typeof sql === 'string' ?
      sql.replaceAll('public.suite_lock_seq_block',process.env.ASTRA156_SEQ) : sql,...args);
  };
} else {
  const run = (cmd,args,env=process.env) => new Promise((resolve,reject) =>
    spawn(cmd,args,{env,stdio:'inherit'}).on('error',reject).on('exit',resolve));
  (async () => {
    if (process.env.DATABASE_URL) throw Error('Use the default local test configuration');
    const name = 'public.astra156_' + randomUUID().replaceAll('-','');
    const client = new Client({connectionString:'postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/yaarian_t009_test'}); // pragma: allowlist secret
    await client.connect();
    try {
      await client.query('CREATE SEQUENCE ' + name + ' START WITH 2000');
      const held = run('node',[join(__dirname,'pr146-r2-opus-1641-pairkey.mjs'),process.cwd(),'25','12']);
      await new Promise(resolve=>setTimeout(resolve,1000));
      process.exitCode = await run('npx',['vitest','run','src/pr141-opus-1221-1223.test.ts','-t','1221:'],
        {...process.env,ASTRA156_SEQ:name,NODE_OPTIONS:'--require='+__filename});
      console.log((await client.query('SELECT last_value,is_called FROM '+name)).rows);
      if (await held !== 0) throw Error('holder failed');
    } finally {
      await client.query('DROP SEQUENCE IF EXISTS '+name);
      await client.end();
    }
  })();
}
