import {Client} from 'pg';
const url=new URL(process.env.DATABASE_URL);
if(url.host!=='127.0.0.1:5433'||url.pathname!=='/yaarian_t051h9a_a2_test') throw new Error('unexpected review database');
url.pathname='/postgres';
const admin=new Client(url.href);
await admin.connect();
try {
  await admin.query('DROP DATABASE yaarian_t051h9a_a2_test');
  const {rows}=await admin.query("SELECT datname FROM pg_database WHERE datname = 'yaarian_t051h9a_a2_test'");
  console.log('Remaining review database rows',rows);
} finally {
  await admin.end();
}
