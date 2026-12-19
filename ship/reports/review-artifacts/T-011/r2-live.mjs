// 4305ce5 scripts over T-009 c17359c backend and built shared, same npm lockfile.
// From projects/yaarian, run node --import tsx r2-live.mjs with local test stack.
import assert from 'node:assert/strict';
import cp from 'node:child_process';
import {syncBuiltinESMExports} from 'node:module';
import {randomUUID,createHash} from 'node:crypto';
import {Client} from 'pg';
import {Redis} from 'ioredis';
import {withBackend,isolatedStorage} from './scripts/e2e-backend.ts';
import {HttpClient} from './scripts/e2e-client.ts';
const storage=isolatedStorage('yaarian_e2e_'+'0'.repeat(24));
const admin=new Client({connectionString:new URL('/postgres',storage.DATABASE_URL).href,connectionTimeoutMillis:2500});
const redis=new Redis(storage.REDIS_URL,{lazyConnect:true,retryStrategy:()=>null,connectTimeout:2500});
const spawn=cp.spawn;
const tmp={TMPDIR:process.env.TMPDIR,npm_config_cache:process.env.npm_config_cache,TSX_DISABLE_CACHE:'1'};
let name, env, oid, ready=false;
const lookup=async()=> (await admin.query('SELECT oid FROM pg_database WHERE datname=$1',[name])).rows[0]?.oid;
try {
  await admin.connect();
  await redis.connect();
  assert.equal(await redis.ping(),'PONG');
  console.log('Local Postgres and Redis reachable');
  const prior=new Set((await admin.query("SELECT datname FROM pg_database WHERE left(datname,12)='yaarian_e2e_'")).rows.map(r=>r.datname));
  Object.assign(process.env,{PGDATABASE:'shared',DATABASE_URL:new URL('/yaarian',storage.DATABASE_URL).href,REDIS_URL:storage.REDIS_URL+'/5',REDIS_PREFIX:'shared'});
  assert(!process.env.YAARIAN_E2E_BASE_URL);
  cp.spawn=(bin,args,opts)=>{
    env=opts.env;
    name=env.REDIS_PREFIX;
    assert.match(name,/^yaarian_e2e_[a-f0-9]{24}$/);
    assert(!prior.has(name));
    assert.equal(env.PGDATABASE,undefined);
    assert.equal(env.DATABASE_URL,isolatedStorage(name).DATABASE_URL);
    assert.equal(env.REDIS_URL,storage.REDIS_URL);
    assert(args.at(-1).endsWith('/e2e-server.ts'));
    console.log('Fresh child namespace, parent settings excluded',name);
    return spawn(bin,args,{...opts,env:{...env,...tmp},stdio:['ignore','ignore','inherit']});
  };
  syncBuiltinESMExports();
  await withBackend(async base=>{
    oid=await lookup();
    assert(oid);
    const db=new Client({connectionString:env.DATABASE_URL,connectionTimeoutMillis:2500});
    await db.connect();
    try {
      const state=(await db.query("SELECT current_database() AS db, (SELECT count(*) FROM schema_migrations)::int AS migrations, (SELECT count(*) FROM accounts)::int AS accounts")).rows[0];
      assert.equal(state.db,name); assert(state.migrations>0); assert.equal(state.accounts,0);
      ready=true;
      console.log('Fresh database observed with migrations',state.migrations,'accounts',state.accounts);
      const installId=randomUUID();
      const key=(prefix,op,input)=>prefix+':limit:'+op+':'+createHash('sha256').update(input).digest('hex');
      const keys=[key(name,'register',installId),key(name,'registerGlobal','all'),key('yaarian','register',installId),key('shared','register',installId)];
      assert.deepEqual(await redis.mget(...keys),[null,null,null,null]);
      const response=await fetch(new URL('/v1/accounts',base),{method:'POST',headers:{'content-type':'application/json'},redirect:'error',
        body:JSON.stringify({installId,clientVersion:'1.0.0',declaredAdult:true,handle:'chaiowl',acceptedTermsVersion:'2026-12-18'})});
      assert.equal(response.status,201);
      const body=await response.json();
      assert.equal((await db.query('SELECT 1 FROM accounts WHERE install_id=$1 AND id=$2',[installId,body.accountId])).rowCount,1);
      assert.deepEqual(await redis.mget(...keys),['1','1',null,null]);
      for(const k of keys.slice(0,2)) assert((await redis.ttl(k))>0);
      console.log('201, matching row in fresh DB, own register and global counts 1, expiring, default and inherited register keys absent');
      const ws=new HttpClient(base,body.sessionToken).events();
      try {await ws.ready(); console.log('Real T-009 signaling handshake accepted');} finally {ws.close();}
    } finally {await db.end();}
  });
  for (const [label,patch] of Object.entries({
    duplicate:{},missingPrefix:{REDIS_PREFIX:undefined},sharedPrefix:{REDIS_PREFIX:'shared'},
    missingDB:{DATABASE_URL:undefined},sharedDB:{DATABASE_URL:process.env.DATABASE_URL},
    missingRedis:{REDIS_URL:undefined},wrongRedis:{REDIS_URL:process.env.REDIS_URL}
  })) {
    const result=cp.spawnSync(process.execPath,['--import','tsx','scripts/e2e-server.ts'],{
      env:{...env,...tmp,...patch},encoding:'utf8',timeout:7000});
    assert.equal(result.status,1,label);
    assert.equal(result.stderr.trim(),'backend not available: isolated startup failed');
    assert.equal(await lookup(),oid);
    console.log(label,'refused, exit 1');
  }
} finally {
  cp.spawn=spawn; syncBuiltinESMExports();
  redis.disconnect();
  try {
    if(ready && oid && (await lookup())===oid && /^yaarian_e2e_[a-f0-9]{24}$/.test(name)){
      await admin.query('DROP DATABASE "'+name+'"');
      assert.equal(await lookup(),undefined);
      console.log('Verified removal of this run’s database only',name);
    }
  } finally {await admin.end();}
}
