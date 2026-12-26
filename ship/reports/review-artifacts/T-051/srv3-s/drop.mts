import {readConfig} from '../../projects/yaarian/services/backend/src/config.ts'
import {createAppPool} from '../../projects/yaarian/services/backend/src/app.ts'
const url=new URL(readConfig().DATABASE_URL)
if(url.hostname!=='127.0.0.1'||process.env.YAARIAN_TEST_DATABASE!=='yaarian_srv3s_test')throw Error()
url.pathname='/postgres'
const pool=createAppPool(url.href)
try{await pool.query('DROP DATABASE yaarian_srv3s_test')
console.log((await pool.query("select count(*) from pg_database where datname='yaarian_srv3s_test'")).rows)}finally{await pool.end()}
