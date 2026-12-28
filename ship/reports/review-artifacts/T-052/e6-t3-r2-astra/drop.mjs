import {createRequire} from 'node:module'
const {Client} = createRequire(new URL('../../projects/yaarian/services/backend/package.json',import.meta.url))('pg')
if(process.argv.length!==3 || process.argv[2]!=='yaarian_t052t3r2a_test')throw Error('unexpected database')
const client=new Client({host:'127.0.0.1',port:5432,user:'yaarian',password:'yaarian_dev_only',database:'postgres',connectionTimeoutMillis:5000})
await client.connect()
try {
  console.log((await client.query('DROP DATABASE yaarian_t052t3r2a_test')).command)
} finally {await client.end()}
