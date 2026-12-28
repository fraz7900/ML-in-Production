import {Client} from "../../projects/yaarian/node_modules/pg/esm/index.mjs";
const db=new Client({host:"127.0.0.1",port:5432,database:"postgres",user:"yaarian",password:"yaarian_dev_only"});
await db.connect();
try { console.log((await db.query("DROP DATABASE yaarian_t052s2ar2a_guard_test")).command); }
finally { await db.end(); }
