import {spawn,spawnSync} from "node:child_process"
import {fileURLToPath} from "node:url"
import {setTimeout as sleep} from "node:timers/promises"
import {makeKit} from "./kit.ts"
const {world,sql,make,standing}=makeKit()
const cwd=fileURLToPath(new URL("../../projects/yaarian/services/backend/",import.meta.url))
const people=["a","b","c","d","e","f","g","h","i","j","k","l"].map(id=>({id:"acct_astra_review_fixture_"+id,state:id==="a"?"closed":id==="c"?"asked":"open",hours:710}))
const pairs=[null,null,null,24,104,null].map((removed,i)=>({a:people[2*i],b:people[2*i+1],id:"f"+(i+1),removed,chat:true,messages:2,consent:true,calls:[{id:"call"+i,held:{},people:2,state:"declined"}]}))
const requests=["accepted","cancelled","declined","expired","expired"].map((status,i)=>({from:people[0+2*i],to:people[1+2*i],status,id:"req"+i,hours:i===4?47:70}))
const opts=(mode)=>({cwd,env:{PATH:process.env.PATH,DEPLOY_ENV:"development",NODE_ENV:"development",DATABASE_URL:world.pool.options.connectionString,PORT:"0",CONSENT_ERA:"9",FRIEND_CALLS_ENABLED:"false",ERASING:mode}})
const command=(mode,...args)=>{
 const r=spawnSync(process.execPath,["--import","tsx","src/safety/erase/main.ts",...args],{...opts(mode),encoding:"utf8",timeout:70000})
 console.log(args,r.status,r.stdout,r.stderr)
 return r.stdout
}
async function server(mode,work){
 const child=spawn(process.execPath,["--import","tsx","src/index.ts"],opts(mode))
 let out=""
 for(const stream of [child.stdout,child.stderr])stream.on("data",b=>{out+=b;console.log(mode,String(b).trim())})
 const exit=new Promise(resolve=>child.once("exit",resolve))
 try{
  await vi.waitFor(()=>expect(out).toContain('{"commit":'),{timeout:20000,interval:100})
  await work()
 }finally{
  const t=Date.now()
  if(child.exitCode===null)child.kill("SIGTERM")
  const timer=setTimeout(()=>child.kill("SIGKILL"),45000)
  const code=await exit
  clearTimeout(timer)
  console.log(mode,"exit",code,Date.now()-t)
  expect(code,out).toBe(0)
 }
}
const ids=async t=>(await sql("SELECT id FROM "+t+" ORDER BY id")).map(x=>x.id)
const inventory=async label=>{
 console.log(label,JSON.stringify(await standing()))
 for(const t of ["reports","talk_requests","friendships","calls","friend_requests","messages"])console.log(t,await ids(t))
 console.log("hashes",await sql("SELECT count(sign_in_hash) FROM account_erasures"),"era",await sql("select era from consent_era"))
}
const upkeep=async tag=>{
 await sql("INSERT INTO reports (id,reporter,target,context,category,created_at,retain_until) VALUES ($1,'acct_astra_review_fixture_b','acct_astra_review_fixture_d','profile','spam',now()-interval '31 days',now()-interval '1 day')",["expired_"+tag])
 await sql("INSERT INTO talk_requests (id,kind,requester,recipient,language,prompt_id,status,held,idempotency_key,created_at,expires_at,closed_at) VALUES ($1,'practice','acct_astra_review_fixture_b','acct_astra_review_fixture_d','en','practice_short','cancelled',false,gen_random_uuid()::text,now()-interval '3 days',now()-interval '3 days'+interval '1 minute',now()-interval '3 days')",["treq_astra_review_fixture_"+tag])
 await sql("INSERT INTO invitations(code_hash,created_at,expires_at) VALUES(repeat($1,64),now()-interval '5 days',now()-interval '2 days')",[tag])
}
it("README restore and running modes",async()=>{
 await make({people,pairs,requests,lineAt:96})
 await sql("UPDATE accounts SET bio='review',install_hash=case when status='suspended' then repeat('a',64) end")
 await sql("UPDATE account_erasures SET sign_in_hash='expired', sign_in_kept_until=now()-interval '686 hours'")
 await sql("INSERT INTO blocks(blocker,target) VALUES ('acct_astra_review_fixture_a','acct_astra_review_fixture_e')")
 await sql("INSERT INTO reports(id,reporter,target,context,category,call_id,created_at,retain_until) VALUES('copy','acct_astra_review_fixture_b','acct_astra_review_fixture_a','call','other','call0',now(),now()+interval '1 day')")
 await sql("INSERT INTO reports(id,reporter,target,context,category,message_id,evidence_text,evidence_sent_at,created_at,retain_until) SELECT 'chatcopy','acct_astra_review_fixture_b','acct_astra_review_fixture_a','chat','other',id,text,sent_at,now(),now()+interval '2 days' FROM messages WHERE friendship_id='f1' LIMIT 1")
 await sql("INSERT INTO reports(id,reporter,target,context,category,created_at,preserved,preserved_at,retain_until) VALUES ('kept','acct_astra_review_fixture_b','acct_astra_review_fixture_a','profile','spam',now()-interval '405 days',true,now()-interval '400 days',now()-interval '30 days')")
 await upkeep("a")
 // backup image is the pre-preservation state. Roll the later preservation back to restore this image.
 const c=await world.pool.connect()
 try{
 await c.query("BEGIN")
 console.log("post-backup", (await c.query("UPDATE reports SET preserved=true,preserved_at=now()-interval '2 days',retain_until=now()+interval '366 days' WHERE id='expired_a' RETURNING id,preserved")).rows)
 await c.query("ROLLBACK")
 }finally{c.release()}
 await inventory("restored")
 await server("off",async()=>{
  await sql("ANALYZE")
  expect(command("off","check")).toContain("waiting_for_clock=true")
  const preview=command("off","go-on")
  expect(Math.abs(Date.now()-Date.parse(/clock=(\S+)/.exec(preview)[1]))).toBeLessThan(30000)
  expect(command("off","go-on","--yes")).toContain("status=ok")
  await sleep(2500)
  await inventory("off early")
  expect.soft(await ids("reports"),"README: nothing deleted during inspection").toContain("expired_a")
  expect(await sql("SELECT * FROM consents")).toHaveLength(0)
  expect(await sql("select era::int from consent_era")).toEqual([{era:9}])
  const stamp=(await sql("select line from erase_line"))[0].line
  await sleep(62500)
  await inventory("off after first minute")
  expect((await sql("select line from erase_line"))[0].line>stamp).toBe(true)
  expect(await ids("messages")).toHaveLength(12)
  expect(await ids("calls")).toHaveLength(6)
  expect(await ids("friend_requests")).toHaveLength(5)
  expect(command("off","dry-run")).toContain("due_chats=3 due_messages=6")
 })
 // An unchanged live pair, a one-day pair, and new consents after the restore.
 await sql("INSERT INTO consents(friendship_id,account_id) SELECT id,account_a FROM friendships")
 const stable=()=>sql("SELECT to_jsonb(f) AS pair FROM friendships f WHERE id IN ('f3','f4','f6') ORDER BY id")
 const baseline=await stable()
 await upkeep("b")
 await server("all",async()=>{
  await sleep(65000)
  await inventory("all")
  console.log("shells",JSON.stringify(await sql("SELECT * FROM accounts WHERE id in ('acct_astra_review_fixture_a','acct_astra_review_fixture_c')")))
  console.log("copies",JSON.stringify(await sql("SELECT * FROM reports")))
  console.log("remaining by pair",await sql("select id,chat_erased_at,warmed_up_at,consent_generation_a from friendships order by id"))
  for(const t of ["consents","consent_ops","consent_writers","consent_owners","pair_notice","messages","calls"])console.log(t,await sql("SELECT friendship_id,count(*) FROM "+t+" GROUP BY 1"))
  expect.soft(await stable()).toEqual(baseline)
  expect.soft(await ids("calls")).toEqual(["call2","call3","call5"])
  expect.soft(await ids("friendships")).toEqual(["f3","f4","f5","f6"])
  expect.soft(await ids("friend_requests")).toEqual(["req4"])
  expect.soft(await sql("select id from accounts where erased_at is not null order by id")).toEqual([{id:"acct_astra_review_fixture_a"},{id:"acct_astra_review_fixture_c"}])
  expect.soft(await sql("select id from accounts where bio='review'")).toHaveLength(10)
  expect.soft(await ids("reports")).toEqual(["chatcopy","copy","kept"])
 })
 await upkeep("c")
 await sql("UPDATE friendships SET removed_at=now()-interval '70 hours' WHERE id='f6'")
 await server("chats",async()=>{
  await sleep(64000)
  await inventory("chats")
  expect.soft(await ids("messages")).toHaveLength(4)
  expect.soft(await ids("calls")).toEqual(["call2","call3","call5"])
  expect.soft(await ids("reports"),"README rollback nothing else erased").toContain("expired_c")
 })
})

it("SIGTERM while the real job is waiting on its line",async()=>{
 const lock=await world.pool.connect()
 try{
 await server("all",async()=>{
  await sleep(55000)
  await lock.query("BEGIN")
  await lock.query("SELECT line FROM erase_line FOR UPDATE")
  const pid=(await lock.query("select pg_backend_pid() as pid")).rows[0].pid
  await vi.waitFor(async()=>expect((await sql("select pid from pg_stat_activity where datname=current_database() and $1=ANY(pg_blocking_pids(pid)) AND query LIKE '%WITH sample AS%' ",[pid])).length).toBe(1),{timeout:12000,interval:80})
  console.log("confirmed line wait")
 })
 } finally {await lock.query("ROLLBACK");lock.release()}
})
