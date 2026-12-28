import {s0Violations} from "../../projects/yaarian/services/backend/src/lock-sites.ts"
import {readFileSync,readdirSync} from "node:fs"
const src="projects/yaarian/services/backend/src/"
const files=new Map(readdirSync(src,{recursive:true,encoding:"utf8"}).filter(x=>x.endsWith('.ts')&&!/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(x)).map(x=>[x,readFileSync(src+x,"utf8")]))
const name='safety/erase/request-step.ts', code=files.get(name)!
const stmt=code.split('\n').find(s=>s.includes('FOR NO KEY UPDATE NOWAIT'))!
for (const [nameOfCase,variant] of Object.entries({
 original:code, wait:code.replace("UPDATE NOWAIT","UPDATE"),reverse:code.replace("ORDER BY id FOR","ORDER BY id DESC FOR"),
 update:code.replace("NO KEY UPDATE","UPDATE"),extra:code.replace(stmt,stmt+"\n"+stmt.replace("NO KEY UPDATE","UPDATE")),
 duplicate:code.replace(stmt,stmt+"\n"+stmt),otherIds:code.replace("[ids]);","[[row.recipient]]);"),
 otherFunction:code.replace("eraseRequestStep","eraseManySteps")
})){
 files.set(name,variant)
 console.log(nameOfCase,variant.split("\n").filter(s=>s.includes('FROM accounts WHERE')),s0Violations(files).map(x=>x.rule))
}
