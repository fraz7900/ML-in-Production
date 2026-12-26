import {it,expect} from "vitest"
import {kit,decisionsOn} from "./s/kit.js"
it.each(["bio","gone","decline","reopen","failed","after decision"])("screen %s",async mode=>{
 const k=await kit()
 try{
 const a=await k.people.person(),b=await k.people.person()
 const id=await k.report(a,b)
 const put=async bio=>expect((await k.people.send("PUT","/v1/me/profile",b,{languages:["en"],interests:["music"],bio})).statusCode).toBe(200)
 await put("CurrentOnlyMarker")
 let offline=false
 const pool={connect:async()=>{if(offline)throw Error("offline");return k.command.connect()}}
 const answers={
 bio:["1","1",async()=>{expect((await decisionsOn(k.command,"s2").emptyBio(b.accountId,"CurrentOnlyMarker")).answer).toBe("done");return "e"},async()=>{await put("New visible text");return ""},"b","b","q"],
 gone:["1","1",async()=>{await k.empty();return ""},"b","q"],
 decline:["1","1","yes","m",async()=>{await k.remove(b);return "no"},"","b","b","q"],
 reopen:["1","1","yes","z","","","b","1","yes","b","b","q"],
 failed:["1","1","p","preserve",async()=>{offline=true;return ""},"q"],
 "after decision":["1","1","p","preserve",async()=>{await k.remove(b);return ""},"b","b","q"]
 }
 if(mode==="decline")await k.rawReport(a.accountId,b.accountId)
 const output=await k.stand(answers[mode],{pool,...["decline","reopen"].includes(mode)?{account:a.accountId}:{}})
 const screens=output.join("\n").split("<clear>")
 const reports=screens.filter(s=>s.includes("Now:"))
 const lines=await k.lines()
 console.log(mode,reports.slice(1),screens.slice(-2),lines)
 const opens=lines.filter(l=>l.action==="open_report")
 expect(opens).toHaveLength(mode==="reopen"?2:1)
 expect(opens.every(l=>l.account_id===null)).toBe(true)
 if(mode==="bio"){expect(reports.at(-1)).toContain("New visible text");expect(reports.at(-1)).not.toContain("Now the bio is empty.")}
 if(mode==="gone"||mode==="failed"){
 expect(reports).toHaveLength(mode==="gone"?1:2)
 expect(screens.slice(-2).join(" ")).toContain(mode==="gone"?"not there any more":"It could not be read.")
 }
 if(mode==="decline"){expect(reports[1]).toContain("Not read.");expect(reports[1]).not.toContain("CurrentOnlyMarker")}
 if(mode==="after decision"){expect(reports[2]).toContain("Done.");expect(reports[2]).not.toContain("CurrentOnlyMarker")}
 }finally{await k.close()}
})
