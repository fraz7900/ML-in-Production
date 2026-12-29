import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
const dir = '/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r4-a'
const E='safety/erase/'
const chat='if (batch.deleted > 0) {'
const go='const result = await goOnLine(pool);'
const flip='UPDATE accounts SET receive_calls=NOT receive_calls WHERE profile_erased_at IS NULL'
const onChat=body=>[[E+'chat-step.ts',chat,chat+'\n'+body]]
const behind=body=>[[E+'main.ts',go,body+'\n'+go]]
const doSql="DO $job$ BEGIN "+flip+"; COMMIT; "+flip+"; COMMIT; RAISE EXCEPTION 'after two'; END $job$"
const mark='WHEN a.status <> \'closed\'\n    AND EXISTS'
const used=[['auth/replace.ts',mark,'WHEN EXISTS']]
const missing='const reply = await send("POST", "/v1/friend-requests", a,'
const pending='if (!answer) return { id };'
const route='const body = parse(CallConsentUpdate, request.body);'
const onProbe=body=>[['consent/routes.ts',route,route+`
if ((await pool.query("SELECT 1 FROM friendships WHERE id=$1 AND removed_at IS NOT NULL",[id])).rowCount) {
  ${body}
}`]]
const replica=`const c=await pool.connect()
try {
  await c.query("BEGIN")
  await c.query("SET LOCAL session_replication_role = replica")
  const r=await c.query("${flip}")
  await c.query("COMMIT")
  proof("replica committed "+r.rowCount)
} finally {c.release()}`
const micro=n=>behind(`
const start=await pool.query("UPDATE erase_line SET line=date_trunc('milliseconds',line)+interval '1900 microseconds' RETURNING line::text")
const end=await pool.query("UPDATE erase_line SET line=line-interval '${n} microseconds' RETURNING line::text")
proof([start.rows,end.rows])`)
const queued=(fail,concurrent)=>onChat(`
const q=await pool.connect()
try {
  await q.query("BEGIN")
  ${fail ? `await q.query("INSERT INTO file_bytes(file_id,bytes) VALUES ('missing','x')")`:''}
  const first=q.query("COMMIT").then(()=>proof("commit OK"), e=>proof("commit "+e.code))
  ${concurrent?'':'await first'}
  const next=q.query("${doSql.replace("BEGIN ","BEGIN PERFORM pg_sleep(0.15); ")}").catch(e=>proof([e.code,e.message]))
  await Promise.all([first,next])
  proof((await q.query("SELECT count(*)::int AS changes FROM s7_journal WHERE t='accounts' AND op='UPDATE' AND was->>'receive_calls' <> became->>'receive_calls'")).rows)
} finally {q.release()}`)
const faults={
  doError:onChat(`try { await pool.query("${doSql}") } catch(e) { proof([e.code,e.message]) }`),
  concurrent:queued(true,true), serial:queued(true,false), success:queued(false,true),
  idle:onChat('try { await pool.query("SELECT 1/0") } catch(e) {proof(e.code)}'),
  replica:behind(replica), probe:onProbe(replica), micro800:micro(800), micro1:micro(1),
  missing:[...used,[E+'test-s7-world.ts',missing,'if(answer==="decline"){proof("not created");return undefined}\n'+missing]],
  pending:[...used,[E+'test-s7-world.ts',pending,'if(answer==="decline"){proof("still pending");return {id}}\n'+pending]],
  used, chain:onChat(`const q=await pool.connect()
  try {await q.query("BEGIN");await q.query("${flip}");await q.query("COMMIT AND CHAIN")
    await q.query("${flip}");await q.query("COMMIT");proof("chained")}
  finally {q.release()}`),
  batch:onChat('await pool.query("SELECT 1;SELECT 2");proof("batch")'),
  undone:onProbe(`await pool.query("INSERT INTO consents VALUES ($1,$2) ON CONFLICT DO NOTHING",[id,me])
    await pool.query("DELETE FROM consents WHERE friendship_id=$1 AND account_id=$2",[id,me]);proof("undone")`),
  audit:[],
  extraClock:[[E+'test-s7-model.ts','expect(rest(await snap(db)),','await db.query("'+flip+'"); proof("extra clock write"); expect(rest(await snap(db)),']],
  noGuc:[[E+'test-s7-model.ts',`await db.query("SET LOCAL s7.moving = 'on'");`,'proof("exemption omitted");']],
  extraApp:[[E+'test-s7-world.ts','await db.move(hours);','await db.move(hours);await suite.pool.query("'+flip+'");proof("app write")']],
}
const watch=E+'test-s7-model.ts'
const instrument=[watch,"const sentIn = status();",`const sentIn = status();
if (String(args[0]).startsWith("DO ") || args[0] === "SELECT 1/0") proof(["before",sentIn,String(args[0]).slice(0,10)]);`]
const flags=[watch,'const owed = lost ? blind(lost)',`proof(["error",error.code,sentIn,status(),tags,lost]);const owed = lost ? blind(lost)`]
const revision='87863a8449e4d0b6095a4a6455e3e1e8fcc6475a'
function project(name){
 const old=name.startsWith('old_')
 const fault=name.replace(/^old_/,'')
 const model=['probe','replica','micro800','micro1','undone'].includes(fault)
 const changes=[...faults[fault]]
 if(!old && ['concurrent','serial','success','audit','idle','doError'].includes(fault)) changes.push(instrument,flags)
 const plugin={name:'astra-review',enforce:'pre',transform(code,id){
   const f=id.split('?')[0].split('/services/backend/src/')[1]
   if(!f) return
   let t=code
   if(old && /^safety\/erase\/(test-s7-|s7-).*\.ts$/.test(f)){
     t=execFileSync('git',['show',revision+':projects/yaarian/services/backend/src/'+f],{encoding:'utf8'})
   }
   if(f===E+'s7-cases.test.ts' && fault==='audit') t=readFileSync('/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r4-a/probes.ts','utf8')
   for(const [target,from,to] of changes) if(f===target){
     if(t.split(from).length!==2) throw new Error(name+' anchor '+from)
     t=t.replace(from,()=>to)
   }
   if(t===code && !changes.some(x=>x[0]===f) && !f.includes('s7-')) return
   return {code:t+`\nimport {appendFileSync as recordAstra} from 'node:fs'
function proof(x){recordAstra("${dir}/marks.log", "${name} ${f} "+JSON.stringify(x)+"\\n")}
proof("loaded")\n`,map:null}
 }}
 return {root:process.cwd(),plugins:[plugin],test:{name,dir:'src',include:[E+'s7-'+(model?'model':'cases')+'.test.ts'],testTimeout:60000,hookTimeout:30000}}
}
export default {root:process.cwd(),test:{projects:process.env.FAULTS.split(',').map(project)}}
