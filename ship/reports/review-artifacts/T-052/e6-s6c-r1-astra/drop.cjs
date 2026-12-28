const {Client}=require("../../projects/yaarian/node_modules/pg");
const name=process.argv[2];
if(!["yaarian_t052s6ca_test","yaarian_t052s6ca_guard_test"].includes(name))throw Error("unexpected name");
const db=new Client({connectionString:process.env.DATABASE_URL});
if(db.host!=="127.0.0.1"||Number(db.port)!==5433) throw Error("wrong server");
(async()=>{await db.connect();try{
await db.query("DROP DATABASE IF EXISTS "+name);
console.log(name,(await db.query("SELECT datname FROM pg_database WHERE datname=$1",[name])).rows)
}finally{await db.end()}})()
