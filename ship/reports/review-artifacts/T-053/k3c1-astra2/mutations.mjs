import {spawnSync} from 'node:child_process'
import fs from 'node:fs'
import {fileURLToPath} from 'node:url'
import config from './vitest.config.mjs'
const cases=[
 ['newest','auth/replace','return succeed(db, input, seen, lineId);','return succeed(db, input, linkedTo, lineId);','carries the blocks and restrictions of the newest'],
 ['changed','auth/replace','if (await newest() !== seen) throw new Restart();','void 0;','begins again when a newer'],
 ['bar-label','staff/codes','living.status === "active" ? "still_living" : "barred"','"still_living"','says barred when'],
 ['restart','auth/replace','if (await findByPhone(db, input.installHash)) throw new Restart();','void 0;','lets one phone join with two'],
 ['conflict','auth/replace','throw await nobodyLiving(db, lineId) ?','throw true ?','answers 403, not a taken handle'],
 ['erasure-days','staff/codes','30 * (DAY_MS / 1000)','31 * (DAY_MS / 1000)','gives 30 days'],
 ['close-commit','staff/codes','if (wrote) return { answer: "unsure" };','if (wrote) return { answer: "not_stored" };','says unsure when the COMMIT',2],
 ['issue-commit','staff/codes','if (wrote) return { answer: "unsure" };','if (wrote) return { answer: "not_stored" };','returns unsure with no code',1],
 ['call-event','staff/codes','heldCall: "leave"','heldCall: "wait"','accepted call, the caller leaves by staff close'],
 ['call-owner','auth/close-account','if (heldCall === "leave") return;','void 0;','ringing call, the callee leaves by staff close']
]
const file=fileURLToPath(import.meta.url)
const which=process.env.ASTRA_CASE
if(!which && process.argv[1]===file){
 for(const [name,,,,test] of cases){
  const testFile=name==='issue-commit'?'codes':'k3c1b'
  const run=spawnSync('../../node_modules/.bin/vitest',['run','--config',file,'src/staff/'+testFile+'.test.ts','-t',test,'--reporter=verbose'],{env:{...process.env,ASTRA_CASE:name},encoding:'utf8'})
  const log=run.stdout+run.stderr
  fs.writeFileSync(process.env.TMPDIR+'/'+name+'.log',log)
  const loaded=log.includes('loaded:'+name+'!')
  const red=run.status===1 && /1 failed/.test(log) && /AssertionError|expected .* to/.test(log)
  console.log(name,loaded?'loaded':'UNPROVEN',red?'red':'CHECK',test)
  if(!loaded||!red)process.exitCode=1
 }
}
export default {...config,plugins:[{name:'single-change',enforce:'pre',transform(src,id){
 if(!which)return
 const [name,mod,before,after,,,]=cases.find(c=>c[0]===which)
 if(!id.endsWith('/src/'+mod+'.ts'))return
 const nth=cases.find(c=>c[0]===which)[5]??1
 const bits=src.split(before)
 if(bits.length!==(name.endsWith('commit')?3:2))throw new Error('wrong match count '+name)
 return bits.slice(0,nth).join(before)+after+bits.slice(nth).join(before)+'\nconsole.info("loaded:'+name+'!")\n'
}}]}
