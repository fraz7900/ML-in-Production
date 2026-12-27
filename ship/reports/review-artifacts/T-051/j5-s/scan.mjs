import {s0Violations as head} from "./HEAD/projects/yaarian/services/backend/src/lock-sites.ts"
import {s0Violations as server} from "./server-scan.ts"
import {readdirSync,readFileSync} from "node:fs"
import {execFileSync} from "node:child_process"
const dir='data/j5-s/HEAD/projects/yaarian/services/backend/src/'
const sources=new Map(readdirSync(dir,{recursive:true,encoding:'utf8'}).filter(n=>n.endsWith('.ts')&&!/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(n)).map(n=>[n,readFileSync(dir+n,'utf8')]))
const base=new Map(execFileSync('git',['ls-tree','-r','--name-only','e13b55f1','projects/yaarian/services/backend/src'],{encoding:'utf8'}).trim().split('\n').filter(n=>n.endsWith('.ts')&&!/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(n)).map(n=>[n.split('/src/')[1],execFileSync('git',['show','e13b55f1:'+n],{encoding:'utf8'})]))
const run=(fn,map,file,sql)=>fn(new Map(map).set(file,(map.get(file)??"")+"\nawait db.query("+JSON.stringify(sql)+");")).map(v=>v.rule)
const pred="EXISTS (SELECT 1 FROM account_erasures WHERE account_id = $1)"
const insert="INSERT INTO account_erasures (account_id,asked_at,due_at) VALUES ($1,now(),now()+interval '30 days')"
console.log("baseline",server(base).length,head(sources).length)
for(const file of ['safety/erase/ended.ts','safety/erase/main.ts','staff/decide.ts']){
 console.log(file)
 for(const query of [insert,insert+" ON CONFLICT (account_id) DO UPDATE SET due_at=now()","DELETE FROM account_erasures WHERE "+pred,"WITH d AS (DELETE FROM ONLY public.account_erasures RETURNING *) SELECT "+pred,"UPDATE account_erasures SET due_at=now() WHERE "+pred,"TRUNCATE account_erasures","SELECT "+pred+"; DELETE FROM -- note\n account_erasures","UPDATE accounts SET bio = '' WHERE NOT "+pred,"UPDATE accounts SET bio = '' WHERE NOT "+pred.replace("$1)","$1 FOR UPDATE)")]){
 console.log(query, 'server',run(server,base,file,query).length,'J5',run(head,sources,file,query))
 }
}
