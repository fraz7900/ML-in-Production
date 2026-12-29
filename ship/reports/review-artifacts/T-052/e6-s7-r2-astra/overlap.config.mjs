import {fileURLToPath} from "node:url"
const marks=fileURLToPath(new URL("./marks.log",import.meta.url))
function project(label){
 const plugin={name:label,enforce:"pre",transform(code,id){
   if(id.endsWith("/src/consent/v3.ts")){
    for(const [from,get] of [['const writer = parse(ConsentNonce, request.headers[CONSENT_WRITER_HEADER]);',true],['requireSame(update.friendshipId, id);',false]]){
     if(code.split(from).length!==2)throw Error("anchor "+from)
     code=code.replace(from,()=>from+`
      if (${get?"true":"update.enabled"} && (await pool.query("SELECT 1 FROM friendships WHERE id=$1 AND removed_at IS NOT NULL",[id])).rowCount) {
        await sleep(900)
        const changed=await pool.query("${get?"INSERT INTO consents VALUES ($1,$2) ON CONFLICT DO NOTHING":"DELETE FROM consents WHERE friendship_id=$1 AND account_id=$2"}",[id,me])
        overlapProof(id+" ${get?"GET":"PUT"} affected="+changed.rowCount+" at "+Date.now())
        throw new HttpError(404,"not_found")
      }`)
    }
   }else if(label==="serialPair" && id.endsWith("/src/safety/erase/test-s7-world.ts")){
     const from="later.push(send(...of));"
     if(code.split(from).length!==2)throw Error("serial anchor")
     code=code.replace(from,"valid(await send(...of));")
   }else return
   return {code:code+'\nimport {appendFileSync as writeOverlap} from "node:fs";function overlapProof(s){writeOverlap('+JSON.stringify(marks)+','+JSON.stringify(label+" ")+'+s+"\\n")}overlapProof("loaded '+id.split("/src/").pop()+'")',map:null}
 }}
 return {root:process.cwd(),plugins:[plugin],test:{name:label,dir:"src",include:["safety/erase/s7-model.test.ts"],hookTimeout:15000,testTimeout:15000}}
}
export default {root:process.cwd(),test:{projects:[project("overlap"),project("serialPair")]}}
