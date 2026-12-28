import {createRequire} from "node:module";
import {readConfig} from "../../projects/yaarian/services/backend/src/config.ts";
const {Client}=createRequire(new URL("../../projects/yaarian/services/backend/package.json",import.meta.url))("pg");
const url=new URL(readConfig({NODE_ENV:"test"}).DATABASE_URL);
if(url.hostname!=="127.0.0.1"||url.port!=="5432"||url.search)throw Error("only local default");
url.pathname="/postgres";
const db=new Client({connectionString:url.href});
await db.connect();
try{
 switch(process.argv[2]){
 case "yaarian_t052s1r4a_guard_test": await db.query("DROP DATABASE yaarian_t052s1r4a_guard_test");break;
 case "yaarian_t052s1r4a_test": await db.query("DROP DATABASE yaarian_t052s1r4a_test");break;
 case "yaarian_t052s1r4b_guard_test": await db.query("DROP DATABASE yaarian_t052s1r4b_guard_test");break;
 case "yaarian_t052s1r4b_test": await db.query("DROP DATABASE yaarian_t052s1r4b_test");break;
 default: throw Error("not assigned");
 }
 console.log(process.argv[2],"rows remaining",(await db.query("SELECT 1 FROM pg_database WHERE datname=$1",[process.argv[2]])).rowCount);
}finally{await db.end()}
