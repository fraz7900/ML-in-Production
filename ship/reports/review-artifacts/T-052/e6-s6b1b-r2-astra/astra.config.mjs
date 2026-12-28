import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
const mode = process.env.ASTRA_CASE
const mutations = {
  acceptedOnly: ['NOT (${over}) OR', "c.state = 'accepted' OR"],
  noAcceptanceTime: ['NOT (${over}) OR', '(NOT (${over}) AND c.accepted_at IS NULL) OR'],
  oldWins: ['AND (NOT (${over}) OR', 'AND NOT ${callWaitsForRoomSql} AND (NOT (${over}) OR'],
  earlyRoom: ["interval '1 hour'", "interval '1 minute'"]
}
export default {
 test:{testTimeout:15000, hookTimeout:15000},
 plugins:[{name:'astra', enforce:'pre', transform(code,id){
   if(id.endsWith('/safety/erase/call-step.ts')){
     if(mode==='old') code=execFileSync('git',['show','d86c7b89e8165ce04684ef58d571b1c5d5140e6b:projects/yaarian/services/backend/src/safety/erase/call-step.ts'],{encoding:'utf8'})
     else if(mode!=='controls'){
       const [a,b]=mutations[mode]
       if(code.split(a).length!==2) throw Error('target missing or repeated')
       code=code.replace(a,b)
     }
     return code+'\nconsole.log("ASTRA LOADED '+mode+'",callNotHeldSql("f"),callWaitsForRoomSql);\n'
   }
   if(mode==='controls' && id.endsWith('/safety/erase/loop-all.test.ts')){
     const at=code.indexOf('  // A live call cannot be erased')
     if(at<0)throw Error('insert point')
     return 'import {allTroubles} from "./all-queues.js";\n'+code.slice(0,at)+readFileSync('../../../../data/t052-s6bb2-a/extra.txt','utf8')+'\n'+code.slice(at)
   }
 }}]
}
