import {isolatedDatabase} from "../../projects/yaarian/services/backend/src/test-db.ts"
import {buildApp} from "../../projects/yaarian/services/backend/src/app.ts"
import {callPeople} from "../../projects/yaarian/services/backend/src/test-call-ends.ts"
import {idleMedia} from "../../projects/yaarian/services/backend/src/pair-lock-harness.ts"
import {RateLimiter} from "../../projects/yaarian/services/backend/src/limits.ts"
import {eraseChatStep} from "../../projects/yaarian/services/backend/src/safety/erase/chat-step.ts"
Object.assign(process.env,{DEPLOY_ENV:"test",YAARIAN_TEST_DATABASE:"yaarian_f6eo_test"})
delete process.env.DATABASE_URL
delete process.env.REDIS_URL
RateLimiter.prototype.check=async()=>{}
const suite=await isolatedDatabase(), pool=suite.pool
const app=buildApp({...suite,media:idleMedia})
const p=callPeople(app,pool)
const a=await p.person(),b=await p.person()
const fr=await p.enabled(a,b)
const msg=(await pool.query("UPDATE messages SET sent_at='2026-01-01T00:00:00.654321Z' WHERE sender=$1 RETURNING id",[b.accountId])).rows[0].id
console.log("blocked", (await p.block(b,a)).statusCode)
await pool.query("UPDATE friendships SET removed_at=now()-interval $$49h$$")
await pool.query("UPDATE erase_line SET line=(SELECT removed_at FROM friendships WHERE id=$1)",[fr])
const report=()=>Promise.resolve(p.send("POST","/v1/reports",a,{context:"chat",category:"harassment",targetAccountId:b.accountId,messageId:msg}))
console.log("equality",await eraseChatStep(pool,fr))
const c=await pool.connect()
await c.query("BEGIN")
await c.query("LOCK TABLE reports IN SHARE MODE")
const r=report()
let hit=false
for(let i=0;i<150;i++){
 if((await c.query("SELECT 1 FROM pg_locks WHERE database=(SELECT oid FROM pg_database WHERE datname=current_database()) AND relation='reports'::regclass AND mode='RowExclusiveLock' AND NOT granted AND pg_backend_pid()=ANY(pg_blocking_pids(pid))")).rowCount){hit=true;break}
 await new Promise(res=>setTimeout(res,10))
}
console.log("real insert waiting",hit)
await pool.query("UPDATE erase_line SET line=line+interval '1 microsecond'")
console.log("during",await eraseChatStep(pool,fr),await eraseChatStep(pool,fr))
await c.query("COMMIT")
c.release()
console.log("report", (await r).statusCode, "retry",(await report()).statusCode, (await pool.query("SELECT message_id=$1 AS same,evidence_text='hello' AS copy,evidence_sent_at::text FROM reports",[msg])).rows)
await app.close()
await suite.close()
