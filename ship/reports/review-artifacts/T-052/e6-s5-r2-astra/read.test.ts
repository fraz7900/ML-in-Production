import {it,expect} from 'vitest'
import {readdirSync,readFileSync} from 'node:fs'
import {s0Violations,scanSource} from '@src/lock-sites'
const src=new URL('../../projects/yaarian/services/backend/src/',import.meta.url)
const files=new Map(readdirSync(src,{recursive:true,encoding:'utf8'}).filter(n=>n.endsWith('.ts')&&!/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(n)).map(n=>[n,readFileSync(new URL(n,src),'utf8')]))
it('baseline',()=>expect(s0Violations(files)).toEqual([]))
it.each(['lockErasePair','lockPairKeys'])('S0-9 rejects key from readCall via %s',name=>{
 const file='calls/routes.ts',modified=new Map(files)
 const marker='  return { ...row, state: row.projected_state } as CallRow;'
 const extra=name==='lockErasePair'?'if ("release" in db && row.kind === "friend") await lockErasePair(db, row.friendship_id);':'if ("release" in db) await lockPairKeys(db, [row.caller,row.callee], "shared");'
 const code=(name==='lockErasePair'?'import {lockErasePair} from "../db.js";\n':'')+files.get(file).replace(marker,extra+'\n'+marker)
 expect(code.includes(extra)).toBe(true)
 modified.set(file,code)
 const violations=s0Violations(modified)
 console.log(extra,violations)
 expect(violations.some(v=>v.file===file && v.rule.startsWith(name==='lockPairKeys'?'S0-9':'T-052 lockErasePair'))).toBe(true)
})
