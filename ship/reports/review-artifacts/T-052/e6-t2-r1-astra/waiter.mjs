import {readFileSync,writeFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
process.chdir(import.meta.dirname)
process.env.YAARIAN_TEST_DATABASE='yaarian_t052t2a_test'
process.env.YAARIAN_DB_TESTS='1'
const paths=['src/calls/routes.ts','src/calls/terminal.ts','src/test-call-ends.ts','src/t2-old-calls.test.ts']
const originals=paths.map(p=>readFileSync(p,'utf8'))
const [routes,terminal,helper,test]=originals
for(const mode of ['natural','slow','delivered']){
 try{
 const code=routes.replace('  await lockPairKeys(db, [initial.caller, initial.callee], "shared");',
 '  console.error("TRACE lock", viewerId ? "action" : "delivery", (await db.query("select pg_backend_pid() as pid")).rows[0].pid); await lockPairKeys(db, [initial.caller, initial.callee], "shared");')
 .replace('    // A live-only lookup','    if(viewerId && live && !await one(db,"SELECT 1 FROM calls WHERE id=$1",[id])){console.error("TRACE mutant reached");throw new HttpError(503,"internal")}\n    // A live-only lookup')
 writeFileSync(paths[0],code+'\nconsole.error("LOADED-missing503")\n')
 writeFileSync(paths[1],terminal.replace('  if (!call || !call.known','  console.error("TRACE action plain read",Boolean(call)); if (!call || !call.known'))
 writeFileSync(paths[2],helper.replace('const waits = async () => (await pool.query("SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))", [pid])).rowCount;',
 'const waits = async () => { const {rows}=await pool.query("SELECT pid,query FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))", [pid]); if(rows.length)console.error("TRACE waiter",JSON.stringify(rows));return rows.length; };')
 .replace('await client.query("COMMIT");','await client.query("COMMIT");console.error("TRACE deletion committed");'))
 let body=test.replace('const call = state === "ended" ? await hungUp() : await people.friendCall(state);\n      const reply = await people.whileHeld',
 'const sent=vi.spyOn(Delivery.prototype,"event"); const call = state === "ended" ? await hungUp() : await people.friendCall(state);\n'+
 (mode==='delivered'?'await vi.waitFor(()=>expect(sent.mock.calls.some(([,e])=>e.type==="call.ringing"&&e.call.id===call.id)).toBe(true));':'')+'\n      const reply = await people.whileHeld')
 if(mode!=='natural')body=body.replace('}, () => knock(door, call.caller, call.id));','}, async () => {await delay(150); return knock(door, call.caller, call.id)});')
 writeFileSync(paths[3],body)
 const result=spawnSync('node_modules/.bin/vitest',['run','--disableConsoleIntercept','--no-fsModuleCache','--maxWorkers=1',paths[3],'-t','when the ringing call is deleted'],{encoding:'utf8'})
 const log=result.stdout+result.stderr
 writeFileSync('waiter-'+mode+'.log',log)
 console.log(mode,result.status,log.split('\n').filter(l=>/TRACE|LOADED|AssertionError|Tests +[0-9]/.test(l)))
 }finally{paths.forEach((file,i)=>writeFileSync(file,originals[i]))}
}
