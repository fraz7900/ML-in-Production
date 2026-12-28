import {it,expect} from 'vitest'
import {readdirSync,readFileSync} from 'node:fs'
import {s0Violations,scanSource} from '@src/lock-sites'
const src=new URL('../../projects/yaarian/services/backend/src/',import.meta.url)
const files=new Map(readdirSync(src,{recursive:true,encoding:'utf8'}).filter(n=>n.endsWith('.ts')&&!/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(n)).map(n=>[n,readFileSync(new URL(n,src),'utf8')]))
it('baseline',()=>expect(s0Violations(files)).toEqual([]))
it.each(['report','row first','other job'])('flags %s',kind=>{
 const altered=new Map(files)
 const file=kind==='report'?'safety/routes.ts':'safety/erase/next.ts'
 const call='await lockErasePair(db, friendshipId);'
 if(kind==='report')altered.set(file,files.get(file).replace('await lockPairKeys(db, [me, target], "shared");','await lockPairKeys(db, [me, target], "shared");\n      await lockErasePair(db, body.friendshipId);'))
 else altered.set(file,'export async function next(db, friendshipId) {\n'+(kind==='row first'?'await db.query("SELECT id FROM calls WHERE friendship_id=$1 FOR UPDATE",[friendshipId]);\n':'')+call+'\n}')
 const found=scanSource(file,altered.get(file))
 console.log(kind,found.filter(s=>s.text.includes('lockErasePair')),s0Violations(altered))
 expect(found.some(s=>s.text.includes('lockErasePair'))).toBe(true)
 expect(s0Violations(altered).length).toBeGreaterThan(0)
})
