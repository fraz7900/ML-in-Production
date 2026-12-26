import {admin,name} from "./base.mts"
if(name!=="yaarian_f6rs_test")throw Error()
const pool=admin()
try{
 if((await pool.query("SELECT current_database() AS db")).rows[0].db!=='postgres')throw Error()
 await pool.query("DROP DATABASE yaarian_f6rs_test")
 const check=await pool.query("SELECT 1 FROM pg_database WHERE datname='yaarian_f6rs_test'")
 console.log('yaarian_f6rs_test present',check.rowCount)
 if(check.rowCount!==0)throw Error()
}finally{await pool.end()}
