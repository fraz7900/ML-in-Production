import pg from '../../projects/yaarian/node_modules/pg/lib/index.js';
const admin = new pg.Client({host:'127.0.0.1', port:5432, user:'yaarian', password:'yaarian_dev_only', database:'postgres'});
await admin.connect();
try {
  await admin.query('DROP DATABASE yaarian_t052s1r2a_test');
  console.log((await admin.query("SELECT count(*) AS remaining FROM pg_database WHERE datname = 'yaarian_t052s1r2a_test'")).rows);
} finally {await admin.end()}
