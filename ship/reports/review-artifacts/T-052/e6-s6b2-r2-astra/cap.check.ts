import {makeKit} from "./kit.ts"
import {createEraseLoop} from "@erase/loop.js"
import {runEraseCommand} from "@erase/main.js"
const {world,sql,erase,numbers}=makeKit()
it("README after_go_on counts compared with a single unmodified turn",async()=>{
 await sql("insert into accounts(id,handle,terms_version,declared_adult) select 'acct'||g,'acct'||g,current_date,true from generate_series(0,501)g")
 await sql("insert into friend_requests(id,sender,recipient,intro_prompt_id,status,created_at,expires_at) select 'req'||g,'acct0','acct'||g,'new_here','expired',now()-interval '396 hours',now()-interval '60 hours' from generate_series(1,501)g")
 await sql("update erase_line set line=now()-interval '96 hours'")
 const dry=await erase("dry-run",{erasing:"all"})
 console.log(dry)
 expect(dry.lines[1]).toBe("after_go_on:")
 expect(await runEraseCommand(world.pool,["go-on","--yes"],console.log)).toBe(0)
 const words=[]
 const l=createEraseLoop({pool:world.pool,mode:"all",consentEra:Number((await sql("select era from consent_era"))[0].era),warn:w=>words.push(w)})
 const count=async()=>Number((await sql("select count(*) from friend_requests"))[0].count)
 await l.tick()
 const left=await count(),second=numbers((await erase("dry-run")).lines)["requests.rows"]
 console.log("after first turn",{left,second,words})
 expect(second).toBe(left)
 await l.tick()
 await l.close()
 console.log("after two",await count())
 expect(words).not.toContain("erase_failed")
 expect(501-left).toEqual(numbers(dry.lines)["requests.rows"])
})
