import base from "./fault.config.mjs"
import {fileURLToPath} from "node:url"
const proof=fileURLToPath(new URL("./question.txt",import.meta.url))
const question=process.env.S7_QUESTION==="yes"
const settings=process.env.S7_SETTINGS==="yes"
const plugin={name:"seed-real-opener",enforce:"pre",transform(code,id) {
 if(!id.endsWith("/src/safety/erase/test-s7-world.ts")) return
 const anchor='to: b.accountId, introPromptId: "new_here"'
 if(code.split(anchor).length!==2) throw Error("bad request anchor")
 return {code:code.replace(anchor,question?'to: b.accountId, introPromptId: "ask_song"':anchor)
 .replace('const f = (await request(a, b, "accept"))!.friendship!;',`const f = (await request(a, b, "accept"))!.friendship!;
   const observed=(await eyes.query("SELECT opener_prompt_id FROM friendships WHERE id=$1",[f])).rows[0]
   proofLog("opener="+observed.opener_prompt_id)`)
 .replace("await Promise.all(later);",`await Promise.all(later);
    proofLog("probe h="+m.v+" erased="+Boolean(before.get("friendships").get(f)?.chat_erased_at)+" calls="+calls.length+" requests="+asked.length)`)
 + '\nimport {appendFileSync as appendProof} from "node:fs";\nfunction proofLog(what){appendProof('+JSON.stringify(proof)+','+JSON.stringify((question?"question ":"default "))+ '+what+"\\n")}\nproofLog("loaded")\n',map:null}
}}
export default {...base,plugins:settings?[plugin]:[...base.plugins,plugin]}
