import pg from "../../projects/yaarian/node_modules/pg/lib/index.js"
import {readConfig} from "../../projects/yaarian/services/backend/src/config.ts"
import {migrate} from "../../projects/yaarian/services/backend/src/db.ts"
export const name="yaarian_f1f6s_test"
const url=new URL(readConfig({DEPLOY_ENV:'test'}).DATABASE_URL)
if(url.hostname!=='127.0.0.1'||url.port!=='5432')throw Error()
url.pathname='/postgres'
export const admin=()=>new pg.Pool({connectionString:url.href,connectionTimeoutMillis:2000,max:1})
export async function db(schema,apply=true){
 if(!/^s[a-z0-9]+$/.test(schema)) throw Error()
 const u=new URL(url)
 u.pathname='/'+name
 u.searchParams.set("options","-c search_path="+schema+" -c statement_timeout=15000")
 const pool=new pg.Pool({connectionString:u.href,connectionTimeoutMillis:2500,max:4})
 await pool.query("CREATE SCHEMA "+schema)
 if(apply)await migrate(pool)
 return pool
}
