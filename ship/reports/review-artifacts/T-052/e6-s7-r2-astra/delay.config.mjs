import {appendFileSync} from "node:fs"
import {fileURLToPath} from "node:url"
const marks=fileURLToPath(new URL("./marks.log",import.meta.url))
const e="safety/erase/"
function project(label,src){
 const plugin={name:label,enforce:"pre",transform(code,id){
   let from,to
   if(id.endsWith("/src/consent/v3.ts")){
    from="requireSame(update.friendshipId, id);"
    to=from+`
      if ((await pool.query("SELECT 1 FROM friendships WHERE id=$1 AND removed_at IS NOT NULL",[id])).rowCount) {
        await sleep(1400)
        const changed=await pool.query(update.enabled?"INSERT INTO consents VALUES ($1,$2) ON CONFLICT DO NOTHING":"DELETE FROM consents WHERE friendship_id=$1 AND account_id=$2",[id,me])
        delayProof(id+" enabled="+update.enabled+" affected="+changed.rowCount)
        throw new HttpError(404,"not_found")
      }`
   }else if(label==="serial" && id.endsWith("/src/safety/erase/test-s7-world.ts")){
     from="later.push(send(...of));"
     to="valid(await send(...of));"
   }else return
   if(code.split(from).length!==2)throw Error(label+" match "+from)
   return {code:code.replace(from,()=>to)+'\nimport {appendFileSync as writeDelay} from "node:fs";function delayProof(s){writeDelay('+JSON.stringify(marks)+','+JSON.stringify(label+" ")+'+s+"\\n")}delayProof("loaded '+id.split("/src/").pop()+'")',map:null}
 }}
 return {root:process.cwd(),plugins:[plugin],test:{name:label,dir:"src",include:[e+src+".test.ts"],hookTimeout:15000,testTimeout:15000}}
}
export default {root:process.cwd(),test:{projects:[project("latePut","s7-model"),project("serial","s7-model"),project("older","f7-story")]}}
