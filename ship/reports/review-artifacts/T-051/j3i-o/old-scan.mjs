import {execFileSync} from 'node:child_process'
import {readdirSync,readFileSync,writeFileSync} from 'node:fs'
import * as head from '../../projects/yaarian/services/backend/src/lock-sites.ts'
const src='projects/yaarian/services/backend/src/'
const real=new Map(readdirSync(src,{recursive:true,encoding:'utf8'}).filter(x=>x.endsWith('.ts')&&!/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(x)).map(x=>[x,readFileSync(src+x,'utf8')]))
const scans=[]
for(const ref of ['27c2e354','e25fc882','7fae2485']){
 writeFileSync('data/j3i-o/old-'+ref+'.mts',execFileSync('git',['show',ref+':'+src+'lock-sites.ts']))
 scans.push(await import('./old-'+ref+'.mts'))
}
scans.push(head)
console.log('27c2e354 e25fc882 7fae2485 head')
for(const scan of scans)console.log('sites',[...real].flatMap(x=>scan.scanSource(...x)).length,'violations',scan.s0Violations(real).length)
for(const t of ['invitations','account_erasures']){
 const del='DELETE FROM '+t+' WHERE false'
 for(const sql of ['-- tidy up\n'+del,'-- tidy up\\n'+del,'DELETE FROM -- expire old codes\n'+t+' WHERE false','DELETE FROM -- expire old codes\\n'+t+' WHERE false','-- clear old rows\nUPDATE '+t+' SET sign_in_hash=NULL','SELECT 1 -- note\nFROM '+t,'UPDATE ONLY '+t+' SET x=1','UPDATE /*x*/ public.'+t+' SET x=1','DELETE FROM '+t.slice(0,4)+'\\\n'+t.slice(4),'SELECT * FROM '+t+' FOR UPDATE SKIP LOCKED; '+del,"SELECT '--'; "+del,"SELECT '--' FROM "+t,"SELECT '/*'; "+del+"; SELECT '*/'","SELECT '--;' FROM "+t,"SELECT '/*' FROM "+t, "SELECT "+'$'+"{flag ? \"'--'\" : \"''\"} FROM "+t,'-- foo\\r'+del,'-- foo\\x0a'+del,'-- foo\\\n still comment\n'+del,'-- foo\n'+del+' /*unfinished','SELECT 1 /* '+t+' */']){
  const results=[]
  for(const f of t==='invitations'?['friends.ts']:['friends.ts','staff/read.ts','auth/small-clean.ts']){
   const m=new Map()
   m.set(f,real.get(f)+'\nawait db.query('+String.fromCharCode(96)+sql+String.fromCharCode(96)+');')
   results.push(f+' '+scans.map(s=>s.s0Violations(m).filter(v=>v.rule.includes(t)).length).join(' '))
  }
  console.log(JSON.stringify(sql),...results)
 }
}
