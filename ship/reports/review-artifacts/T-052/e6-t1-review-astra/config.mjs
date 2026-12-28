import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
const run=process.env.TRIAL
const dir=resolve('../../../../data/t052-t1-a')
const git=(commit,file)=>execFileSync('git',['show',commit+':projects/yaarian/services/backend/src/'+file],{encoding:'utf8'})
const base='27f2f4440073a7f1bb05e019b8bc930d3cbaa705'
const listed=['friends.ts','calls/routes.ts','consent/confirmation.ts','consent/facts.ts','consent/off.ts','consent/ordering.ts','consent/routes.ts','consent/v3.ts']
const tests='t1-ended-pair.test.ts'
const stamp='consent-legacy-rise-stamps.test.ts'
export default {test:{testTimeout:30000,hookTimeout:20000},plugins:[{
 name:'astra',enforce:'pre',transform(source,id){
 const file=id.split('/backend/src/')[1]
 let s=source
 function edit(a,b){
   if(s.split(a).length!==2)throw Error('pattern '+a)
   s=s.replace(a,()=>b)
 }
 if(['base','prior','terminalBase'].includes(run)&&listed.includes(file))s=git(base,file)
 if(file===tests){
   if(run==='base')s=git('f68e09ed',file)
   if(run.startsWith('terminal'))s=s.slice(0,s.lastIndexOf('});'))+readFileSync(dir+'/terminal.ts','utf8')+'\n});'
   if(run==='drained')edit('    const reply = await people.whileHeld(async (db) => {\n      await lockPairKeys(db as Parameters<typeof lockPairKeys>[0], [caller.accountId', '    await delay(200);\n    const reply = await people.whileHeld(async (db) => {\n      await lockPairKeys(db as Parameters<typeof lockPairKeys>[0], [caller.accountId')
   if(['prior','extra'].includes(run))s=s.slice(0,s.lastIndexOf('});'))+readFileSync(dir+'/extra.ts','utf8')+'\n});'
 }
 if(run==='stale'&&file==='friends.ts')edit('  return checkedFriendship(db, id, me);','  return initial;')
 if(run.startsWith('proposal')&&file==='calls/routes.ts')edit('      await checkedFriendship(db, friendshipId, me);\n      await decideRing(db, services, friendshipId, me);','      await decideRing(db, services, friendshipId, me);')
 if(run==='legacy'&&file==='consent/off.ts')edit('  await lockOffKeys(db, friendshipId, me);\n  return checkedFriendship(db, friendshipId, me);','  const stale = await checkedFriendship(db, friendshipId, me);\n  await lockOffKeys(db, friendshipId, me);\n  return stale;')
 if(['gone','drained'].includes(run)&&file==='calls/routes.ts')edit('if (!live || (viewerId && !await one(db, "SELECT 1 FROM calls WHERE id = $1", [id])))','if (!live)')
 if(run==='removed'&&file==='friends.ts')edit('if (friendship.removed_at || isBlocked || theirs !== "active")','if (isBlocked || theirs !== "active")')
 if(run==='schedule'&&file==='calls/terminal.ts')edit('  const call = await one<Pick<CallRow,','  console.error("action before first read"); await new Promise(r=>setTimeout(r,150)); console.error("action first read now"); const call = await one<Pick<CallRow,')
 if(run==='schedule'&&file==='test-call-ends.ts')edit('      await before();','      console.error("HOLDER observed waiter, committing"); await before();')
 if(run==='schedule'&&file==='calls/routes.ts')edit('  await lockPairKeys(db, [initial.caller, initial.callee], "shared");','  console.error("locking",viewerId?"action":"job"); await lockPairKeys(db, [initial.caller, initial.callee], "shared");')
 if(run==='action'&&file==='calls/routes.ts')edit('const fresh = await expireCall(db, services, deliver, call, now);\n      if (accounts.get(me)', 'if (locked.friendship?.removed_at) throw new HttpError(404,"not_found");\n      const fresh = await expireCall(db, services, deliver, call, now);\n      if (accounts.get(me)')
 if(run.startsWith('force')&&file===stamp){
   if(run==='forceOld')s=git('666254a3',file)
   edit('        sqlSeen.push(text);','        sqlSeen.push(text); if(text.includes("write_stamp")) await new Promise(ok=>setTimeout(ok,180));')
   edit('      if (dispatcherClients.has(this) && !text.startsWith','      if (text.includes("UPDATE accounts") && text.includes("quiet_hours")) { console.error("SETTINGS HELD"); await new Promise(ok=>setTimeout(ok,600)); }\n      if (dispatcherClients.has(this) && !text.startsWith')
   edit('      expect(sqlSeen).toHaveLength(1);','      console.error("QUERIES",sqlSeen.map(q=>q.trim().slice(0,30))); expect(sqlSeen).toHaveLength(1);')
 }
 if(run==='forceTwo'&&file==='consent/notice.ts')edit('    const current = await readNotice(fresh, row.id);\n    if (!current || !mutualAndLive(current) || !sameStamps','    await fresh.query("SELECT 1 FROM consents WHERE friendship_id=$1",[row.id]);\n    const current = await readNotice(fresh, row.id);\n    if (!current || !mutualAndLive(current) || !sameStamps')
 if(s!==source)return s+'\nconsole.error("LOADED '+run+' '+file+'");'
 }
}]}
