import { readdirSync,readFileSync } from 'node:fs'
import {it,expect} from 'vitest'
import {s0Violations,scanSource} from '@src/lock-sites'
const src=new URL('../../projects/yaarian/services/backend/src/',import.meta.url)
const files=new Map(readdirSync(src,{recursive:true,encoding:'utf8'}).filter(n=>n.endsWith('.ts')&&!/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(n)).map(n=>[n,readFileSync(new URL(n,src),'utf8')]))
const step='safety/erase/call-step.ts'
const take='if (!await lockErasePair(db, friendshipId)) return result("nothing_left");'
const key='pg_advisory_xact_lock(LEAST(a.lock_seq, b.lock_seq), GREATEST(a.lock_seq, b.lock_seq))'
it.each([
 ['call rows before P',step,take,'await db.query("SELECT id FROM calls WHERE friendship_id = $1 FOR UPDATE", [friendshipId]);\n        '+take],
 ['P missing',step,take,''],
 ['only in SQL comment','db.ts',key,'/* '+key+' */ pg_advisory_xact_lock_shared(LEAST(a.lock_seq, b.lock_seq), GREATEST(a.lock_seq, b.lock_seq))'],
 ['rename in barrel','keys.ts','','export {lockErasePair as take} from "./db.js";'],
])('%s',(label,file,from,to)=>{
 const original=files.get(file)??''
 const changed=original.replace(from,to)
 expect(changed).not.toBe(original)
 const sources=new Map(files).set(file,changed)
 if(file==='keys.ts')sources.set('job.ts','import {take} from "./keys.js"; export async function job(db,id){ await take(db,id); }')
 const issues=s0Violations(sources)
 console.log(label,issues)
 if(file===step){
  const inventory=scanSource(step,changed).map(s=>s.kind)
  console.log('inventory',inventory)
  expect(inventory).not.toEqual(['helper-call','row-lock'])
  return
 }
 expect(issues.some(v=>v.file===file)).toBe(true)
})
