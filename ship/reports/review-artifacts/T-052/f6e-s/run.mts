import {admin} from './base.mts'
import {spawnSync} from 'node:child_process'
import {resolve} from 'node:path'
import {writeFileSync,symlinkSync,existsSync} from 'node:fs'
const dir=resolve('data/f6e-s')
if(!existsSync(dir+'/node_modules'))symlinkSync(resolve('projects/yaarian/node_modules'),dir+'/node_modules','dir')
const a=admin()
try{
 await a.query("CREATE DATABASE yaarian_f6es_test")
 console.log("created yaarian_f6es_test")
 try {
 const name=process.argv[2]==='tests'?'tests':'probe'
 const r=spawnSync(process.execPath,['--import','./projects/yaarian/node_modules/tsx/dist/loader.mjs',dir+'/'+name+'.mts'],{encoding:'utf8',env:{...process.env,YAARIAN_TEST_DATABASE:'yaarian_f6es_test',YAARIAN_DB_TESTS:'1',DEPLOY_ENV:'test',DATABASE_URL:undefined,REDIS_URL:'redis://127.0.0.1:1',TMPDIR:dir,TSX_DISABLE_CACHE:'1'}})
 writeFileSync(dir+'/'+name+'.log',r.stdout+r.stderr)
 console.log(r.stdout,r.stderr)
 process.exitCode=r.status??1
 }finally{
 await a.query("DROP DATABASE yaarian_f6es_test")
 console.log("dropped yaarian_f6es_test")
 }
}finally{await a.end()}
