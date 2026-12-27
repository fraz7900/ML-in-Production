import {appendFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {Pool,Client} from './clean/projects/yaarian/node_modules/pg/esm/index.mjs';
import {readConfig} from './clean/projects/yaarian/services/backend/src/config.ts';
import {createEraseLoop} from './clean/projects/yaarian/services/backend/src/safety/erase/loop.ts';
const url=new URL(readConfig({DEPLOY_ENV:'test'}).DATABASE_URL);
assert.equal(url.hostname,'127.0.0.1');
url.pathname='/postgres';
const admin=new Client({connectionString:url.href});
const log=new URL('line.log',import.meta.url);
writeFileSync(log,'');
const note=s=>appendFileSync(log,s+'\n');
await admin.connect();
try{
  await admin.query('CREATE DATABASE yaarian_f6fs_test');
  url.pathname='/yaarian_f6fs_test';
  const pool=new Pool({connectionString:url.href,max:1});
  try{
    await pool.query(`CREATE TABLE erase_line(id int PRIMARY KEY, line timestamptz NOT NULL);
      INSERT INTO erase_line VALUES(1,clock_timestamp()-interval '49 hours');
      CREATE FUNCTION fail_at_commit() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'probe at commit'; END $$;
      CREATE CONSTRAINT TRIGGER probe AFTER UPDATE ON erase_line DEFERRABLE INITIALLY DEFERRED
      FOR EACH ROW EXECUTE FUNCTION fail_at_commit();`);
    const c=await pool.connect(), query=c.query.bind(c);
    c.query=async (...args)=>{
      const sql=args[0].text??args[0];
      try{
        const result=await query(...args);
        if(sql.startsWith('WITH sample')){assert(result.rows[0].line instanceof Date);note('line statement returned a date')}
        return result;
      }catch(e){note(sql+' '+e.message);throw e}
    };
    c.release();
    const words=[];
    const loop=createEraseLoop({pool,mode:'off',warn:w=>words.push(w)});
    await loop.tick();
    await loop.close();
    note('mode off, words '+JSON.stringify(words));
    assert.deepEqual(words,['erase_failed']);
  }finally{
    await pool.end();
    await admin.query('DROP DATABASE yaarian_f6fs_test');
    note('dropped yaarian_f6fs_test');
  }
}finally{await admin.end()}
