import {createRequire} from "node:module";
import {readConfig} from "../../projects/yaarian/services/backend/src/config.ts";
const {Client}=createRequire(new URL("../../projects/yaarian/services/backend/package.json",import.meta.url))("pg");
const url=new URL(readConfig({NODE_ENV:"test"}).DATABASE_URL);
if(url.hostname!=="127.0.0.1"||url.port!=="5432"||url.search)throw Error("only local default");
url.pathname="/postgres";
const db=new Client({connectionString:url.href});
await db.connect();
try{
 const names=["yaarian_t052s1r4a_test","yaarian_t052s1r4a_guard_test","yaarian_t052s1r4b_test","yaarian_t052s1r4b_guard_test"];
 console.log((await db.query("SELECT datname FROM pg_database WHERE datname=ANY($1)",[names])).rows);
 console.log((await db.query("SELECT datname,state,wait_event,now()-query_start AS age,left(query,80) AS sql FROM pg_stat_activity WHERE datname=ANY($1) OR query = 'CREATE DATABASE yaarian_t052s1r4a_guard_test'",[names])).rows);
}finally{await db.end()}
