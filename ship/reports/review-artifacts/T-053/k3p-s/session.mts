import {createAppPool} from "../../projects/yaarian/services/backend/src/app.ts"
import {decisionsOn} from "../../projects/yaarian/services/backend/src/staff/decisions.ts"
import {openTerminal} from "../../projects/yaarian/services/backend/src/staff/terminal.ts"
import {once} from "node:events"
const mode=process.argv[2]
const {runMenu}=mode==="delta"?await import("./delta.mts"):mode.startsWith("base")?await import("./before.mts"):await import("../../projects/yaarian/services/backend/src/staff/menu.ts")
const url = new URL(process.env.DATABASE_URL!)
if (url.hostname!=="127.0.0.1"||url.pathname!=="/yaarian_k3ps_test") throw Error("database")
const db=createAppPool(url.href,2)
const terminal=openTerminal(process.stdin,process.stdout)
let lost=false, reads=0
const pool={connect:async()=>{
 if(lost && ++reads===2 && mode.endsWith("mid")){
  console.log("lookup pending")
  await once(process,"SIGCONT")
  await new Promise(r=>setTimeout(r,120))
 }
 const c=await db.connect()
 let wrote=false
 return Object.create(c,{release:{value:c.release.bind(c)},query:{writable:true,value:async(q,...args)=>{
 const result=await c.query(q,...args)
 const sql=typeof q==="string"?q:q.text
 if(sql.includes("INSERT INTO account_erasures"))wrote=true
 if(wrote&&sql==="COMMIT"){lost=true;throw Error("reply lost")}
 return result
 }}})
}}
try{
 await runMenu({terminal,pool,reader:{staff:"s1",account:process.env.STAFF_ACCOUNT},retentionDays:30,adultsOnly:false,invitationRequired:true,act:decisionsOn(pool,"s1")})
} finally { terminal.close();await db.end() }
