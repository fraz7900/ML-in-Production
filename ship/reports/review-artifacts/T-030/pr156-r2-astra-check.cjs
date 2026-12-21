process.env.NODE_ENV="test";
const here=process.cwd()+'/package.json';
const dep=require('node:module').createRequire(here);
const { isolatedDatabase }=dep('tsx/cjs/api').require('./src/test-db.ts',here);
const assert=require('node:assert/strict');
(async()=>{
 const f=await isolatedDatabase();
 const proto=f.pool.constructor.prototype;
 const query=proto.query;
 const seq=f.redisPrefix+'.suite_lock_seq_block', tbl=f.redisPrefix+'.suite_lock_block';
 let failAlter=false, failDelete=false, schema, suite;
 try{
   await f.pool.query('CREATE SEQUENCE '+seq+' START 2145');
   proto.query=function(sql,...args){
     if(typeof sql==='string'){
       sql=sql.replaceAll('public.suite_lock_seq_block',seq).replaceAll('public.suite_lock_block',tbl);
       if(sql.includes('INSERT INTO '+tbl)) schema=args[0][0];
       if(failAlter && sql.startsWith('ALTER TABLE')) return Promise.reject(Error('ALTER fault'));
       if(failDelete && sql.startsWith('DELETE FROM '+tbl)) return Promise.reject(Error('DELETE fault'));
     }
     return query.call(this,sql,...args);
   };
   suite=await isolatedDatabase();
   const s=await suite.pool.query("SELECT nextval(pg_get_serial_sequence('accounts','lock_seq')) AS first");
   assert.equal(s.rows[0].first,'2146000001');
   await suite.pool.query('ALTER TABLE accounts ALTER COLUMN lock_seq RESTART WITH 2147000000');
   const end=await suite.pool.query("SELECT nextval(pg_get_serial_sequence('accounts','lock_seq')) AS last");
   assert.equal(end.rows[0].last,'2147000000');
   await assert.rejects(suite.pool.query("SELECT nextval(pg_get_serial_sequence('accounts','lock_seq'))"),{code:'2200H'});
   console.log('top block',s.rows,end.rows,'then 2200H');
   failDelete=true;
   await assert.rejects(suite.close(),/DELETE fault/);
   suite=null;failDelete=false;
   assert.equal((await f.pool.query('SELECT count(*) FROM '+tbl)).rows[0].count,'1');
   await f.pool.query('ALTER SEQUENCE '+seq+' RESTART WITH 2145');
   suite=await isolatedDatabase();
   assert.equal((await f.pool.query('SELECT block FROM '+tbl+' WHERE schema_name=$1',[suite.redisPrefix])).rows[0].block,2146);
   await suite.close();suite=null;
   console.log('failed delete leaves reclaimable block, takeover OK');
   failAlter=true;
   await assert.rejects(isolatedDatabase(),/ALTER fault/);
   const count=await f.pool.query('SELECT (SELECT count(*) FROM pg_namespace WHERE nspname=$1) schemas,(SELECT count(*) FROM '+tbl+') leases',[schema]);
   assert.deepEqual(count.rows,[{schemas:'0',leases:'0'}]);
   console.log('failed ALTER cleanup',count.rows);
 }finally{
   failDelete=false;
   await suite?.close();
   proto.query=query;
   await f.close();
 }
})().catch(e=>{console.error(e);process.exitCode=1});
