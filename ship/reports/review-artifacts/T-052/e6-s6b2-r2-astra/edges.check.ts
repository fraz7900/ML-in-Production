import {makeKit} from "./kit.ts"
import {createEraseLoop} from "@erase/loop.js"
import {runEraseCommand} from "@erase/main.js"
import {readConfig} from "@backend/config.js"
const {world,sql,make,minutes,standing,erase,numbers,tapped}=makeKit()
const people=[{id:"aaa",state:"closed",hours:700},{id:"bbb",state:"open"}]
const pair={id:"f1",a:people[0],b:people[1],chat:true,consent:true,messages:1,calls:[],removed:null}
const loop=async (extra={})=>createEraseLoop({mode:"all",pool:world.pool,consentEra:Number((await sql("select era from consent_era"))[0].era),warn:console.log,pause:async()=>{},...extra})
it("exact line boundaries at one frozen PostgreSQL time",async()=>{
 for(const age of ["24 hours -1 microsecond","24 hours","24 hours 1 microsecond","48 hours 1 microsecond","72 hours -1 microsecond","72 hours","72 hours 1 microsecond"]){
 await sql("TRUNCATE accounts CASCADE")
 await make({people,pairs:[pair],requests:[],lineAt:48})
 const [{at}]=await sql("SELECT date_trunc('second',now())::text AS at")
 await sql("UPDATE erase_line SET line=$1::timestamptz-$2::interval",[at,age])
 let hits=0
 const patch=text=>text.replace(/(statement_timestamp|clock_timestamp)\(\)/g,()=>{hits++;return "'"+at+"'::timestamptz"})
 const pool=Object.create(world.pool,{query:{value:(text,args)=>world.pool.query(patch(text),args)},connect:{value:async()=>{
   const db=await world.pool.connect()
   return Object.create(db,{release:{value:e=>db.release(e)},query:{writable:true,value:q=>{
    return db.query(typeof q==="string"?patch(q):{...q,text:patch(q.text)})
   }}})
 }}})
 const dry=await erase("dry-run",{},pool)
 const l=await loop({pool})
 await l.tick()
 const gone=1-(await standing()).messages
 console.log("fixed time",age,hits,dry.lines[0],gone)
 expect(hits).toBeGreaterThan(2)
 const wait=age==="24 hours -1 microsecond"||age==="72 hours 1 microsecond"
 expect([dry.code,gone]).toEqual(wait?[1,0]:[0,1])
 if(wait){
 const r=await runEraseCommand(pool,["go-on","--yes"],console.log)
 await l.tick()
 expect([r,(await standing()).messages]).toEqual(age.startsWith("24")?[1,1]:[0,0])
 }
 await l.close()
 }
})

it("between the two reads a bare pair disappears and an account becomes ready",async()=>{
 await make({people:[{...people[0],profile:true},people[1]],pairs:[{...pair,chat:false,messages:0,consent:false}],requests:[],lineAt:48})
 let hit=0
 const pool=tapped(async(text,run,db)=>{
 const r=await run()
 if(text.endsWith(" AS bare")){
 hit++
 console.log("snapshot",(await db.query("select current_setting('transaction_read_only'),pg_current_xact_id_if_assigned() as xid")).rows)
 expect(await sql("delete from friendships where id='f1' returning id")).toHaveLength(1)
 }
 return r
 })
 const x=numbers((await erase("dry-run",{},pool)).lines), y=numbers((await erase("dry-run")).lines)
 console.log("between reads",x,y)
 expect([hit,x["friendships.rows"],x["finished.accounts"],x["finished.after_the_others"],y["friendships.rows"],y["finished.accounts"]]).toEqual([1,1,0,1,0,1])
})
it("stop after first batch then resume",async()=>{
 await make({people,pairs:[pair],requests:[],lineAt:49})
 await sql("insert into messages(id,friendship_id,sender,text,sent_at) select 'extra'||g,'f1','aaa','private',now() from generate_series(1,755)g")
 const before=numbers((await erase("dry-run")).lines)
 let stop
 const l=await loop({pause:async()=>{stop=l.close()}})
 await l.tick(); await stop
 const mid=numbers((await erase("dry-run")).lines)
 await minutes(1)
 const end=numbers((await erase("dry-run")).lines)
 console.log("interrupted",before,mid,end)
 expect([before.due_messages,mid.due_messages,mid.due_chats,end.due_messages,end.due_chats]).toEqual([756,256,1,0,0])
})
it("20k pairs and requests, one turn on 501 eligible requests",async()=>{
 await sql("INSERT INTO accounts(id,handle,terms_version,declared_adult) SELECT 'user'||g,'user'||g,current_date,true FROM generate_series(0,20000)g")
 await sql("INSERT INTO friendships(id,account_a,account_b,since,removed_at) SELECT 'edge'||g,'user0','user'||g,now()-interval '230 hours',case when g%5=0 then now()-interval '55 hours' end FROM generate_series(1,20000)g")
 await sql("INSERT INTO friend_requests(id,sender,recipient,intro_prompt_id,status,created_at,expires_at) SELECT 'req'||g,'user0','user'||g,'new_here','expired',now()-interval '400 hours',now()-interval '60 hours' FROM generate_series(1,501)g")
 await sql("ANALYZE")
 const b=await standing(), start=Date.now(), d=await erase("dry-run")
 console.log("20k",Date.now()-start,d)
 expect(await standing()).toEqual(b)
 expect(d.lines.join(" ")).not.toMatch(/user|edge|req\d/)
 expect(numbers(d.lines)).toMatchObject({due_chats:4000,"requests.rows":501})
 await sql("UPDATE friendships SET removed_at=NULL")
 const before=await erase("dry-run")
 const l=await loop()
 await l.tick()
 const after=await erase("dry-run")
 await l.close()
 console.log("one unpaused real turn",before,after)
 expect(numbers(after.lines)["requests.rows"]).toBe(1)
 await minutes(1)
 expect((await standing()).friend_requests).toBe(0)
})
it("actual 60s timeout with a blocked read",async()=>{
 const h=await world.pool.connect()
 try{
 await h.query("begin")
 await h.query("set local idle_in_transaction_session_timeout=90000")
 await h.query("lock table friend_requests in access exclusive mode")
 const start=Date.now(),out=await erase("dry-run")
 console.log("timeout",Date.now()-start,out)
 expect(out).toEqual({code:1,lines:["erase_timed_out"]})
 }finally{await h.query("rollback");h.release()}
})
it("strict in all environments",()=>{
 const base={DATABASE_URL:process.env.DATABASE_URL,REDIS_URL:"redis://127.0.0.1:6379",DISCOVERY_CURSOR_SECRET:"a".repeat(32),LIVEKIT_URL:"wss://lk.example.invalid",LIVEKIT_API_KEY:"k".repeat(32),LIVEKIT_API_SECRET:"s".repeat(32),LIVEKIT_WEBHOOK_ENABLED:"true",LIVEKIT_WEBHOOK_PORT:"3001",LIVEKIT_ROOM_SCOPE:"exclusive",LIVEKIT_SWEEP_ENABLED:"false",CALL_OCCUPANCY_ENABLED:"false",CONSENT_ERA:"1",INVITATION_REQUIRED:"true",FRIEND_CALLS_ENABLED:"false"}
 for(const DEPLOY_ENV of ["test","development","production","staging"]){
 for(const ERASING of [undefined,"all","off","chats",""," all","all ","ALL","All","all\n","all\t","all,chats","all=true","off ","on","0","every","null","__proto__","true","*"]){
 const parse=()=>readConfig({...base,DEPLOY_ENV,ERASING})
 if([undefined,"all","off","chats"].includes(ERASING))expect(parse()).toMatchObject({ERASING:ERASING??"off",erasingSettingMissing:ERASING===undefined&&["production","staging"].includes(DEPLOY_ENV)})
 else expect(parse).toThrow()
 }
 }
})
