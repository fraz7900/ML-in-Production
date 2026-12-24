import {isolatedDatabase} from '../../projects/yaarian/services/backend/src/test-db.ts'
import {readFileSync} from 'node:fs'
import {runDatabaseConfig} from '../../projects/yaarian/scripts/phone-record-io.ts'
import {createRequire} from 'node:module'
const {Client}=createRequire(process.cwd()+'/package.json')('pg')
try{
 const d=await isolatedDatabase()
 try {
 const {options,...cfg}=runDatabaseConfig('yaarian_e2e_'+'a'.repeat(24))
 const url=new URL(d.config.DATABASE_URL)
 url.searchParams.set('options',url.searchParams.get('options')+' '+options)
 const client=new Client({...cfg,connectionString:url.href})
 await client.connect()
 try{
 console.log((await client.query("show transaction_read_only")).rows)
 for(const [,sql] of readFileSync('scripts/phone-recorder.ts','utf8').matchAll(/const \w+_SQL = "([^"]+)"/g)) console.log(sql,(await client.query(sql)).rows)
 }finally{await client.end()}
 }finally{await d.close()}
}catch(e){console.log(e.code??e.name);process.exitCode=1}
