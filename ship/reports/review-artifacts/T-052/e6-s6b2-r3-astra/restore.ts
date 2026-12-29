import {execFileSync,spawnSync,spawn} from "node:child_process"
import {randomUUID} from "node:crypto"
import {it,describe,expect,vi} from "vitest"
import {readFixtures,ago} from "../../staff/test-read-fixtures.js"
describe("offline restore",()=>{
 const t=readFixtures()
 const {sql}=t
 it("reconcile a lost preservation first, then CLI, then ordinary off startup",async()=>{
  const env={PATH:process.env.PATH,DEPLOY_ENV:"development",DATABASE_URL:t.url,CONSENT_ERA:"19",ERASING:"off",PORT:"0",FRIEND_CALLS_ENABLED:"false"}
  expect(new URL(t.url).pathname).toBe("/yaarian_t052s6r3a_test")
  const a=await t.account(),b=await t.account()
  const pair=await t.friends(a,b,true)
  await sql("UPDATE friendships SET since=now()-interval '200 hours',removed_at=now()-interval '80 hours'")
  await sql("INSERT INTO consents(friendship_id,account_id) VALUES($1,$2)",[pair,a.id])
  await sql("INSERT INTO messages(id,friendship_id,sender,text,sent_at) VALUES('old',$1,$2,'test',now()-interval '90 hours')",[pair,a.id])
  const expired={created_at:ago(800),retain_until:ago(80)}
  const id=await t.report(a,b,expired)
  // Model a later preserve lost when the earlier snapshot is restored.
  const db=await t.pool.connect()
  try{
   await db.query("BEGIN")
   expect((await db.query("UPDATE reports SET preserved=true,preserved_at=now(),retain_until=now()+interval '366 days' RETURNING preserved")).rows).toEqual([{preserved:true}])
   await db.query("ROLLBACK")
  }finally{db.release()}
  await t.report(b,a,{...expired,created_at:ago(780)})
  await sql("UPDATE erase_line SET line=now()-interval '96 hours'")
  const state=async()=> (await sql(`SELECT (SELECT era::int FROM consent_era) era,(SELECT count(*)::int FROM consents) consents,
    (SELECT count(*)::int FROM messages) messages,(SELECT count(*)::int FROM reports) reports,
    (SELECT preserved FROM reports WHERE id=$1) restored`,[id]))[0]
  console.log("before staff",await state())
  expect((await state()).restored).toBe(false)
  const sock="astra_"+randomUUID()
  const tm=(...args)=>execFileSync("tmux",["-L",sock,"-f","/dev/null",...args],{encoding:"utf8"})
  const screen=()=>tm("capture-pane","-pJ","-t","r")
  const wait=s=>expect.poll(screen,{timeout:12000}).toContain(s)
  const type=s=>tm("send-keys","-t","r",s,"Enter")
  tm("new-session","-d","-s","r","-x","160","-y","45","-c",process.cwd(),"env","-i",...Object.entries(env).map(([k,v])=>k+"="+v),"TERM=tmux-256color","STAFF_NAME=s1","node","dist/staff/main.js")
  try{
   await wait("1 open reports")
   type("1"); await wait("Number to open")
   type("1"); await wait("p preserve")
   type("p"); await wait("Type preserve")
   type("preserve"); await wait("Done.")
   console.log("staff", (await t.lines()).map(r=>r.action),await state())
  }finally{tm("kill-session","-t","r")}
  expect((await state()).restored).toBe(true)
  const pre=await state()
  await sql("ANALYZE")
  const cmd=(...args)=>{
   const r=spawnSync(process.execPath,["dist/safety/erase/main.js",...args],{env,encoding:"utf8",timeout:70000})
   console.log(args,r.status,r.stdout,r.stderr)
   expect(r.stderr).toBe("")
   return r.stdout
  }
  const check=cmd("check")
  expect(check).toContain("would_move_hours=48.0 due=0 late=1")
  expect(check).toContain("waiting_for_clock=true")
  expect(cmd("dry-run")).toContain("reason=clock_ahead now=nothing\nafter_go_on:\ndue_chats=1 due_messages=1")
  const preview=cmd("go-on")
  expect(Math.abs(Date.now()-Date.parse(/clock=(\S+)/.exec(preview)[1]))).toBeLessThan(10000)
  expect(cmd("go-on","--yes")).toContain("status=ok")
  expect(cmd("dry-run")).toMatch(/^due_chats=1 due_messages=1\n.*waiting_for_clock=false/)
  expect(await state()).toEqual(pre)
  console.log("after offline commands",pre)
  const server=spawn(process.execPath,["dist/index.js"],{env})
  let out=""
  for(const stream of [server.stdout,server.stderr])stream.on("data",b=>out+=String(b))
  const exit=new Promise(resolve=>server.once("exit",resolve))
  try{
   await vi.waitFor(()=>expect(out).toContain('{"commit":'),{timeout:20000})
   await vi.waitFor(async()=>expect(await state()).toEqual({era:19,consents:0,messages:1,reports:1,restored:true}),{timeout:15000})
   console.log("off after maintenance",await state())
  }finally{
   server.kill("SIGTERM")
   const timer=setTimeout(()=>server.kill("SIGKILL"),30000)
   const code=await exit
   clearTimeout(timer)
   expect(code,out).toBe(0)
  }
 },120000)
})
