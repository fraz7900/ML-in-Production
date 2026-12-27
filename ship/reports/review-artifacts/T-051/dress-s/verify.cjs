const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path')
const cwd=path.resolve('projects/yaarian')
const load=require('node:module').createRequire(cwd+'/package.json')
if(process.argv.includes('--deps')){
 const p=load('./package-lock.json').packages,q=load('./node_modules/.package-lock.json').packages
 let skipped=0
 for(const [k,v] of Object.entries(p)){
  if(!k)continue
  const f=path.join(cwd,k,'package.json')
  if(!fs.existsSync(f)){assert.ok(v.optional,k);skipped++;continue}
  if(!v.link)assert.equal(JSON.parse(fs.readFileSync(f)).version,v.version,k)
  if(v.integrity)assert.equal(q[k]?.integrity,v.integrity,k)
 }
 console.log(Object.keys(p).length,'lock entries, missing optional',skipped)
 process.exit(0)
}
async function verify(){
 const {claimInvitation}=load('./services/backend/dist/auth/invitations.js')
 const formatted='ABCD EFGH JKMN PQRS'
 let hits=0
 const mock={async query(){hits++;return {rows:[{good:true,after_account_id:null}]}}}
 assert.equal((await claimInvitation(mock,formatted)).ok,false)
 assert.equal(hits,0)
 assert.equal((await claimInvitation(mock,formatted.replaceAll(' ',''))).ok,true)
 assert.equal(hits,1)
 console.log('grouped code rejected before SQL, compact code reached stub')
 const {createEraseLoop}=load('./services/backend/dist/safety/erase/loop.js')
 const {createLogging}=load('./services/backend/dist/logging.js')
 const out=[],queries=[]
 const pool={async connect(){return {async query(s){queries.push(s);if(s.includes('UPDATE erase_line'))throw Error('stub line advance failure');return {rows:[]}},release(){}}}}
 const l=createEraseLoop({pool,mode:'chats',warn:createLogging(line=>out.push(line)).warnNotice})
 await l.tick();await l.close()
 assert.equal(queries.filter(q=>q.includes('UPDATE erase_line')).length,1)
 assert.ok(queries.includes('ROLLBACK'))
 assert.deepEqual(out,['{"error":"erase_failed"}\n'])
 console.log('simulated erase line write failure',out)
 const trace=fs.readFileSync(__dirname+'/trace.log','utf8')
 const logs=fs.readFileSync(__dirname+'/server.log','utf8').trim().split('\n').map(s=>JSON.parse(s))
 const errors={}
 for(const o of logs){
  if(o.commit){assert.deepEqual(o,{commit:'unknown'});continue}
  assert.ok(Object.keys(o).every(k=>['method','route','status','duration','error'].includes(k)))
  assert.match(o.method,/^(GET|PUT|POST|DELETE)$/)
  assert.ok(o.status<500)
  assert.match(o.route,/^(unknown|\/v[12]\/[a-zA-Z:/-]+)$/)
  if(o.error){assert.match(o.error,/^(invitation_required|unauthorized|conflict|invalid_request|not_found|kind_disabled|suspended)$/);errors[o.error]=(errors[o.error]||0)+1}
 }
 assert.equal(logs.filter(o=>o.commit).length,2)
 console.log(logs.length,'server lines',errors)
 const rows=trace.split('\n')
 const matching=re=>rows.filter(s=>re.test(s))
 const json=line=>JSON.parse(line.slice(line.indexOf('{')))
 assert.equal(matching(/POST \/v1\/accounts 403 .*invitation_required/).length,4)
 assert.equal(matching(/Blue PUT .*profile 400/).length,3)
 assert.match(matching(/Blue GET .*messages 200/)[0],/Walnut tea/)
 assert.equal(matching(/WS Blue chat.message  Walnut/).length,0)
 assert.equal(matching(/WS .*consent.updated true/).length,2)
 assert.match(trace,/calls and talk requests \[\{"calls":"0","requests":"0"\}\]/)
 assert.match(trace,/closed Dusk 1008[\s\S]*closed Dusk 1008/)
 assert.match(trace,/WS closed Amber 1008/)
 assert.match(trace,/due=1 late=0[\s\S]+due=0 late=0/)
 const [before,after]=matching(/^chats /).map(s=>JSON.parse(s.slice(6)))
 assert.equal(before[0].messages,'10');assert.equal(before[0].opener_prompt_id,'ask_tea')
 assert.equal(after[0].messages,'0');assert.equal(after[0].opener_prompt_id,null);assert.ok(after[0].clear && after[0].chat_erased_at)
 assert.deepEqual(after.slice(1),before.slice(1))
 assert.match(trace,/report copy retained .*true[\s\S]+Reported message, sent .*\n│ Juniper tea/)
 assert.equal(matching(/^SIGTERM .* \[0,null\]/).length,2)
 assert.equal(matching(/^WS .*chat.message  Maple on restart/).length,2)
 assert.match(trace,/dropped yaarian_dress_test\nRedis 9 deleted by exact name \d+ remaining 0\nserver log lines \d+ sensitive matches 0/)
 console.log('rehearsal checks passed')
 const {require:readTS}=load('tsx/cjs/api')
 const {inboxRows}=readTS(cwd+'/apps/mobile/src/viewmodel/requests.ts',__filename)
 const {helloChoices}=readTS(cwd+'/apps/mobile/src/viewmodel/discovery.ts',__filename)
 const {items}=json(matching(/^Dusk GET .*friend-requests 200 .*voice_later/)[0])
 assert.equal(helloChoices(null,false).some(c=>c.selection.introPromptId==='voice_later'),false)
 const rendered=inboxRows(items,items[0].to).incoming[0].introText
 console.log('sender option hidden, recipient sees',rendered)
 if(/voice chat/i.test(rendered))console.log('F-T-051-701 reproduced')
}
verify().catch(e=>{console.error(e);process.exitCode=1})
