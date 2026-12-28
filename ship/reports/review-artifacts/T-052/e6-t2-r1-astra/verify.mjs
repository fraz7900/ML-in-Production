import {readFileSync,writeFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
process.chdir(import.meta.dirname)
process.env.YAARIAN_TEST_DATABASE='yaarian_t052t2a_test'
process.env.YAARIAN_DB_TESTS='1'
function check(label,file,pattern,red){
 const r=spawnSync('node_modules/.bin/vitest',['run','--disableConsoleIntercept','--no-fsModuleCache','--maxWorkers=1',file,'-t',pattern],{encoding:'utf8'})
 const log=r.stdout+r.stderr
 writeFileSync(label+'.log',log)
 console.log(label,r.status,log.match(/Tests +[^\n]*/)?.[0],log.match(/LOADED-.*/)?.[0])
 if(r.status!==+red||!log.includes("LOADED-")||red&&!log.includes('AssertionError'))process.exitCode=1
}
const read='src/calls/routes.ts',token='src/rooms/mint-precheck.ts',f7='src/safety/erase/f7-story.test.ts'
const routes=readFileSync(read,'utf8'),mint=readFileSync(token,'utf8'),story=readFileSync(f7,'utf8')
try{
 writeFileSync(read,routes.replace('if (!live || (viewerId','if (false && (!live || (viewerId').replace('[id]))) {','[id])))) {')+'\nconsole.error("LOADED-lost-live")\n')
 check("live-repeat","src/t2-old-calls.test.ts","deleted between",false)
}finally{writeFileSync(read,routes)}
try{
 writeFileSync(read,routes.replace('if (!result) throw new HttpError(404','if (!result) throw new HttpError(503')+'\nconsole.error("LOADED-lost-terminal")\n')
 check("terminal-repeat","src/t2-old-calls.test.ts","deleted between",false)
 check("terminal-t1","src/t1-ended-pair.test.ts","final terminal row",true)
}finally{writeFileSync(read,routes)}
try{
 writeFileSync(read,routes.replace('if (!live || (viewerId','if (viewerId && live && !await one(db, "SELECT 1 FROM calls WHERE id = $1", [id])) throw new HttpError(503, "internal"); if (!live || (viewerId')+'\nconsole.error("LOADED-deleted503")\n')
 check("deleted503","src/t2-old-calls.test.ts","deleted between",true)
}finally{writeFileSync(read,routes)}
try{
 writeFileSync(token,mint.replace('if (!call.known)','if (false)')+'\nconsole.error("LOADED-oldf7")\n')
 writeFileSync(f7,story.replace('expect(wire(await send("POST", token, chat.l))).toEqual(missing);','expect((await send("POST", token, chat.l)).statusCode).toBe(403);'))
 check("oldf7",f7,"F7 case 8",false)
}finally{writeFileSync(token,mint);writeFileSync(f7,story)}
