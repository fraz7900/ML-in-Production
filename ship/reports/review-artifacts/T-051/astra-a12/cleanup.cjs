// Run from projects/yaarian.
const {Client}=require(process.cwd()+"/node_modules/pg");
const db=new Client("postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/postgres");
(async()=>{
 await db.connect();
 try{
  await db.query("DROP DATABASE yaarian_astra_a12_test");
  const result=await db.query("SELECT datname FROM pg_database WHERE datname = 'yaarian_astra_a12_test'");
  console.log("Remaining databases with this exact name:",result.rowCount);
 }finally{await db.end()}
})();
