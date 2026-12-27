import {it,expect} from 'vitest'
import {kit} from './s/kit.js'
it("768b reject invitation on first write",async()=>{
 const k=await kit()
 try{
 await k.sql("ALTER TABLE invitations ADD CONSTRAINT reject_test CHECK (false)")
 const out=(await k.stand(["3","no","new","","q"])).join("\n")
 console.log(out)
 expect(await k.sql("SELECT count(*)::int n FROM invitations")).toEqual([{n:0}])
 expect((await k.lines()).filter(r=>r.action==="invite")).toHaveLength(0)
 expect(out).not.toContain("not known")
 expect(out).toContain("No code was made.")
 }finally{await k.close()}
})
