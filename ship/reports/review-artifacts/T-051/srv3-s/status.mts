import {readConfig} from '../../projects/yaarian/services/backend/src/config.ts'
import {createAppPool} from '../../projects/yaarian/services/backend/src/app.ts'
const url=new URL(readConfig().DATABASE_URL)
url.pathname='/yaarian_srv3s_test'
const pool=createAppPool(url.href)
try{console.log((await pool.query("select state,wait_event,count(*),max(now()-query_start) from pg_stat_activity where datname=current_database() group by state,wait_event")).rows)
console.log((await pool.query('select last_value from public.suite_lock_seq_block')).rows)}finally{await pool.end()}
