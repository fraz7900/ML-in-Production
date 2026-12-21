// From services/backend run node <this file>. Only scratch schemas and a private allocator.
// Pause A inside nextval using a sequence DDL lock to model descheduling after snapshot.
// B creates its schema, claims a stale row and advances the sequence by one rotation.
// Pass --control to create both schemas before A starts. Only B should win then.
const control = process.argv.includes("--control");
process.env.NODE_ENV='test';
const dep = require('node:module').createRequire(process.cwd()+'/package.json');
const {Pool} = dep('pg');
const {readConfig} = dep('tsx/cjs/api').require('./src/config.ts',process.cwd()+'/package.json');
const url=new URL(readConfig().DATABASE_URL);
url.pathname='/yaarian_t009_test';
const pool=new Pool({connectionString:url.href,statement_timeout:10000});
const a='astra_'+require('node:crypto').randomUUID().replaceAll('-','');
const b=a+'_b';
const tbl=a+'.suite_lock_block', seq=a+'.suite_lock_seq_block';
const src=require('node:fs').readFileSync('src/test-db.ts','utf8');
// Adapted to head: the claim is a read statement plus an owner-matched claim statement (extracted from src/test-db.ts).
const bt=String.fromCharCode(96);
const scr=t=>t.replaceAll('public.',a+'.').replace('${SUITE_LOCK_BLOCKS}','2146');
const readSql=scr(src.match(/WITH candidate AS[^\x60]+USING \(block\)/)[0]);
const insSql=scr(src.match(/INSERT INTO public\.suite_lock_block \(block, schema_name\) VALUES \(\$1, \$2\) ON CONFLICT \(block\) DO NOTHING/)[0]);
const updSql=scr(src.match(/UPDATE public\.suite_lock_block SET schema_name = \$2[^\x60]+nspname = \$3\)/)[0]);
async function finish(c,read,schema){ // mirrors the head loop body after the read statement
  const {block,owner,owner_exists}=read.rows[0];
  if(owner_exists) return [];
  const claim= owner===null ? await c.query(insSql,[block,schema]) : await c.query(updSql,[block,schema,owner]);
  return claim.rowCount===1 ? [{block}] : [];
}
async function claimOnce(c,schema){ return finish(c,await c.query(readSql),schema); }
(async()=>{
  const slow=await pool.connect(), fast=await pool.connect();
  let pending;
  try {
    await pool.query(`CREATE SCHEMA ${a}; CREATE TABLE ${tbl}(block int PRIMARY KEY,schema_name text NOT NULL);
      INSERT INTO ${tbl} VALUES(2,'${a}_gone'); CREATE SEQUENCE ${seq}`);
    if(control) await pool.query('CREATE SCHEMA '+b);
    await fast.query('BEGIN');
    await fast.query('ALTER SEQUENCE '+seq+' CACHE 1');
    pending=slow.query(readSql);
    const start=Date.now();
    while(!(await pool.query('SELECT $1::int = ANY(pg_blocking_pids($2)) AS waiting',[fast.processID,slow.processID])).rows[0].waiting){
      if(Date.now()-start>3000)throw Error('A did not wait');
    }
    if(!control) await pool.query('CREATE SCHEMA '+b);
    const winner={rows:await claimOnce(fast,b)};
    await fast.query(`SELECT nextval('${seq}') FROM generate_series(1,2145)`);
    await fast.query('COMMIT');
    const late={rows:await finish(slow,await pending,a)};
    const live=await pool.query('SELECT count(*) FROM pg_namespace WHERE nspname IN ($1,$2)',[a,b]);
    console.log({B:winner.rows,A:late.rows,live:live.rows[0].count,lease:(await pool.query('SELECT * FROM '+tbl)).rows});
    require('node:assert/strict').deepEqual(winner.rows,[{block:2}]);
    require('node:assert/strict').deepEqual(late.rows,[], 'A must skip block 2 while B is live');
  } finally {
    await fast.query('ROLLBACK');
    await pending?.catch(()=>{});
    slow.release();fast.release();
    await pool.query(`DROP SCHEMA IF EXISTS ${b}; DROP SCHEMA IF EXISTS ${a} CASCADE`);
    await pool.end();
  }
})().catch(e=>{console.error(e);process.exitCode=1});
