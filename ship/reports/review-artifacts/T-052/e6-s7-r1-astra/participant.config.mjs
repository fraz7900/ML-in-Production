import original from "./fault.config.mjs"
import {fileURLToPath} from "node:url"
const proof=fileURLToPath(new URL("./participants.txt", import.meta.url))
const plugin={name:"prove-held-participants",enforce:"pre", transform(code,id) {
 if(!id.endsWith("/src/safety/erase/test-s7-world.ts"))return
 const hook='if (way === "stuck") { stuck.add(id);'
 if(code.split(hook).length!==2) throw Error("wrong match count")
 return {code:code.replace(hook,`if (way === "stuck") {
   const count = async () => (await eyes.query("SELECT 1 FROM call_participants WHERE call_id=$1",[id])).rowCount
   const before=await count()
   const token=await send("POST","/v1/calls/"+id+"/token",caller)
   expect(token.statusCode).toBe(200)
   const after=await count()
   appendProof(${JSON.stringify(proof)}, "before token="+before+" after token="+after+"\\n")
   stuck.add(id);`)+'\nimport {appendFileSync as appendProof} from "node:fs";appendProof('+JSON.stringify(proof)+',"fixture loaded\\n")',map:null}
}}
export default {...original,plugins:[...original.plugins,plugin]}
