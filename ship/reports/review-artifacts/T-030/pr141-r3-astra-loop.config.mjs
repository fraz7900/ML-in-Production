import {execFileSync} from "node:child_process"
// From services/backend, R=artifact directory. For each mode:
// MODE=1241 ../../node_modules/.bin/vitest run src/consent-v3-routes.test.ts --config "$R/pr141-r3-astra-vitest.config.mjs" -t 1241
// 1242 filter 1242, 1243 filter 'OFF takes', 1262 filter 1262,
// 1261 and serial filter '1201|1202 refuses|1203|GET answers'. probe filter 'r3 '.
import {readFileSync} from 'node:fs'
const mode=process.env.MODE
export default {test:{fsModuleCache:false},plugins:[{name:'review',enforce:'pre',transform(s,id){
 if(id.endsWith('/consent/v3.ts')){
  if(process.env.BASELINE) return execFileSync("git",["show","47e1ab8:projects/yaarian/services/backend/src/consent/v3.ts"],{encoding:"utf8"})
  if(mode==='1241') return s.replace(/app.addHook\("onSend"[\s\S]*?\n  \}\);/,'')
  if(mode==='1242') return s.replace('beforeDeadline(timing, rate.check("consentConfirm", me))','rate.check("consentConfirm", me)')
  if(mode==='1243') return s.replace('await lockLiveCalls(db, id);',`$&
  if (!update.enabled) await db.query("UPDATE calls SET state = 'ended' WHERE friendship_id = $1 AND state = 'ringing'", [id]);`)
  if(mode==='1262') return s.replace('Math.floor(remainingMs(deadline))','12000')
 }
 if(id.endsWith('/consent-v3-routes.test.ts')){
  if(mode==='1261'||mode==='serial'){
   if(mode==='1261') s=s.replace(/it\("F-T-030-120[13]/g,m=>m.replace('it(', 'it.concurrent('))
   return 'import { beforeEach } from "vitest";\n'+s.replace('let counter = 0;',`$&
    const live = new Set<string>();
    beforeEach(({task})=>{
      live.add(task.name);
      if(live.size>1 && [...live].some(n=>/1201|1203/.test(n))) expect.soft([...live]).toHaveLength(1);
      return ()=>{live.delete(task.name)};
    });`)
  }
  if(mode==='probe') return s.slice(0,s.lastIndexOf('});'))+readFileSync(process.env.PROBE,'utf8')+'\n});'
 }
}}]}
