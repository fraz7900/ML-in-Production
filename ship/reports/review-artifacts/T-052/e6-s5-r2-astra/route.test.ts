import {it,expect} from 'vitest'
import {readdirSync,readFileSync} from 'node:fs'
import {s0Violations,scanSource} from '@src/lock-sites'
const src=new URL('../../projects/yaarian/services/backend/src/',import.meta.url)
const files=new Map(readdirSync(src,{recursive:true,encoding:'utf8'}).filter(n=>n.endsWith('.ts')&&!/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(n)).map(n=>[n,readFileSync(new URL(n,src),'utf8')]))
it('baseline',()=>expect(s0Violations(files)).toEqual([]))
it.each(['lockErasePair','lockPairKeys','alias'])('S0-11 forbids exclusive pair key in POST reports via %s',helper=>{
 const altered=new Map(files),file='safety/routes.ts'
 const shared='await lockPairKeys(db, [me, target], "shared");'
 const expr=helper==='lockPairKeys'?'await lockPairKeys(db, [me, target], "exclusive");':`
      const pairRow = await one<{id:string}>(db,"SELECT id FROM friendships WHERE account_a=$1 AND account_b=$2", orderedPair(me,target));
      if(pairRow) await ${helper}(db, pairRow.id);`
 const change=files.get(file).replace('import { dbNow,','import { dbNow, '+(helper==='alias'?'lockErasePair as alias, ':helper==='lockErasePair'?'lockErasePair, ':'')).replace(shared,shared+'\n      '+expr)
 expect(change.includes(expr)).toBe(true)
 altered.set(file,change)
 const issues=s0Violations(altered)
 console.log(expr,scanSource(file,change).filter(s=>s.text.includes('pairRow')),issues)
 expect(issues.some(v=>v.file===file && v.rule.startsWith(helper==='lockPairKeys'?'S0-11':'T-052 lockErasePair'))).toBe(true)
})
