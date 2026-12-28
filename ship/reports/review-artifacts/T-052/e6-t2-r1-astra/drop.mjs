import pg from 'pg'
const own="yaarian_t052t2a_test"
if(process.argv[2]!==own || process.argv.length!==3)throw Error("wrong database")
const url=new URL(process.env.DATABASE_URL??"postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/yaarian")
if(url.hostname!=="127.0.0.1")throw Error("loopback required")
url.pathname="/postgres"
url.search=""
const pool=new pg.Pool({connectionString:url.href,connectionTimeoutMillis:2500})
try{
 await pool.query("DROP DATABASE yaarian_t052t2a_test")
 if((await pool.query("SELECT 1 FROM pg_database WHERE datname=$1",[own])).rowCount!==0)throw Error("still exists")
 console.log("Dropped and verified",own)
}finally{await pool.end()}
