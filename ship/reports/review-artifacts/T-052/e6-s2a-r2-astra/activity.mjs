import {Client} from "../../projects/yaarian/node_modules/pg/esm/index.mjs";
const c=new Client({host:"127.0.0.1",port:5432,database:"yaarian_t052s2ar2a_test",user:"yaarian",password:"yaarian_dev_only"});
await c.connect();
try{
console.log((await c.query("select state,wait_event,now()-state_change age,left(query,60) sql from pg_stat_activity where datname=current_database() and pid<>pg_backend_pid()")).rows);
console.log((await c.query("select last_value from public.suite_lock_seq_block")).rows);
}finally{await c.end()}
