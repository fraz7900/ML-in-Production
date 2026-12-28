import {createRequire} from "node:module";
import assert from "node:assert/strict";
import {eraseMap} from "../../projects/yaarian/services/backend/src/safety/erase/map.ts";
import {testDatabaseName,testDatabaseUrl,isolatedDatabase} from "../../projects/yaarian/services/backend/src/test-db.ts";
import {readConfig} from "../../projects/yaarian/services/backend/src/config.ts";
const {Client}=createRequire(new URL("../../projects/yaarian/services/backend/package.json",import.meta.url))("pg");
delete process.env.DATABASE_URL;
delete process.env.REDIS_URL;
process.env.NODE_ENV="test";
process.env.YAARIAN_TEST_DATABASE="yaarian_t052s1r4a_test";
const guard="yaarian_t052s1r4a_guard_test";
const url=new URL(readConfig().DATABASE_URL);
assert.equal(url.hostname,"127.0.0.1");
assert.equal(url.port,"5432");
assert.equal(url.search,"");
const tables=Object.values(eraseMap);
console.log("tables columns keys expressions",tables.length,tables.flatMap(t=>t.columns.flatMap(c=>c[0])).length,tables.flatMap(t=>Object.keys(t.foreignKeys??{})).length,tables.flatMap(t=>Object.keys(t.expressions??{})).length);
for(const bad of ["","postgres","yaarian","yaarian_a/b_test","yaarian_live_test","yaarian_production_test","yaarian_staging_test","yaarian_X_test","yaarian_"+ "a".repeat(51)+"_test","yaarian_dev","yaarian_hi_test\n"]){
 await assert.rejects(testDatabaseUrl(bad),/YAARIAN_TEST_DATABASE/);
}
console.log("invalid names refused",testDatabaseName({YAARIAN_TEST_DATABASE:guard}),"also valid as ordinary");
for(const arg of [undefined,guard]){
 const db=new Client({connectionString:(await testDatabaseUrl(arg)).href});
 await db.connect();
 try{
  const result=await db.query("SELECT current_database() AS name, pg_try_advisory_lock(786195052) AS free");
  console.log(result.rows);
  assert.equal(result.rows[0].name,arg??process.env.YAARIAN_TEST_DATABASE);
  assert.equal(result.rows[0].free,true);
 }finally{await db.end()}
}
const s=await isolatedDatabase();
try{
 const res=await s.pool.query("SELECT table_name,column_name FROM information_schema.columns WHERE table_schema=current_schema() AND is_nullable='NO'");
 console.log("NOT NULL emptied",res.rows.filter(r=>eraseMap[r.table_name].columns.some(([ns,d])=>d==="emptied"&&ns.includes(r.column_name))));
 console.log("relevant FK order",(await s.pool.query(`SELECT conrelid::regclass AS child,confrelid::regclass AS parent FROM pg_constraint WHERE contype='f' AND connamespace=current_schema()::regnamespace AND confrelid IN ('friendships'::regclass,'calls'::regclass,'talk_requests'::regclass)`)).rows);
}finally{await s.close()}
