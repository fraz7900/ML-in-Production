import {describe,it,expect} from 'vitest'
import {randomUUID} from 'node:crypto'
import {readFixtures,ago} from '../../projects/yaarian/services/backend/src/staff/test-read-fixtures.ts'
import {readReport,declineReport,livePairOf} from '../../projects/yaarian/services/backend/src/staff/report.ts'
import {runMenu} from '../../projects/yaarian/services/backend/src/staff/menu.ts'
import {decisionsOn} from '../../projects/yaarian/services/backend/src/staff/decisions.ts'
import {reportScreen} from '../../projects/yaarian/services/backend/src/staff/screens.ts'
import {eraseProfileStep} from '../../projects/yaarian/services/backend/src/safety/erase/profile-step.ts'
const first="You know one of these two people. Read it anyway? Type yes: "
const third="What was between you and these people may be erased, so we can't tell whether you knew them. Do you want to open it? Type yes: "
describe("Astra T4",()=>{
 const t=readFixtures()
 async function setup(){
   const me=await t.account(),by=await t.account(),target=await t.account(randomUUID())
   await t.sql("UPDATE accounts SET created_at=now()-interval '710 hours'")
   await t.sql("UPDATE accounts SET created_at=now()-interval '700 hours' WHERE id=$1",[me.id])
   const reader={staff:"s1",account:me.id}
   const id=await t.report(by,target,{created_at:ago(699),retain_until:ago(-21),text:"FirstEvidence"})
   await t.sql("INSERT INTO erase_line(id,line) VALUES(1,now()-interval '48 hours') ON CONFLICT(id) DO UPDATE SET line=excluded.line")
   return {me,by,target,reader,id}
 }
 async function erase(a){
   await t.sql("UPDATE accounts SET status='closed',closed_at=now()-interval '701 hours',line_id=coalesce(line_id,gen_random_uuid()) WHERE id=$1",[a.id])
   expect(await eraseProfileStep(t.pool,a.id)).toBe(true)
 }
 const remove=()=>t.sql("DELETE FROM consent_owners; DELETE FROM pair_notice; DELETE FROM friendships")
 function hook(match,before,fn){
   let calls=0,err
   const pool={connect:async()=>{
     const c=await t.pool.connect()
     return Object.create(c,{release:{value:(...args)=>c.release(...args)},query:{value:async(sql,...args)=>{
       const pause=sql.includes(match)&&!calls
       const go=async()=>{calls++;try{
         const pid=(await c.query('SELECT pg_backend_pid() AS p')).rows[0].p
         const pid2=(await t.sql('SELECT pg_backend_pid() AS p'))[0].p
         expect(pid2).not.toBe(pid)
         await fn()
         console.log('barrier',before?'before':'after',match,pid,pid2)
       }catch(e){err=e;throw e}}
       if(pause&&before)await go()
       const result=await c.query(sql,...args)
       if(pause&&!before)await go()
       return result
     }}})
   }}
   return {pool,check(){if(err)throw err;expect(calls).toBe(1)}}
 }
 for(const decline of [false,true])for(const order of ['before','after','between','rollback']){
   it((decline?'decline':'read')+' '+order,async()=>{
     const {reader,me,target,id}=await setup()
     if(order!=='between'){
       await t.friends(me,target)
       await t.sql("UPDATE friendships SET since=now()-interval '699 hours'")
       if(order!=='rollback')await erase(target)
       expect(await readReport(t.pool,reader,id)).toEqual({answer:'you_know_them'})
     }
     const h=hook('FROM friendships WHERE',order==='before'||order==='rollback',async()=>{
       if(order==='between')await erase(target)
       else if(order==='rollback')await t.sql("BEGIN; UPDATE accounts SET profile_erased_at=now(),terms_version=null,interests='{}',languages='{}',declared_adult=false,receive_calls=false,profile_set=false,practice_requests=false; ROLLBACK")
       else await remove()
     })
     const answer=await (decline?declineReport:readReport)(h.pool,reader,id)
     h.check()
     expect(answer).toEqual({answer:decline?'noted':['before','between'].includes(order)?'cannot_tell':'you_know_them'})
     expect(await t.lines()).toEqual(decline?[{action:'refused',report_id:id}]:[])
     if(order==='after')expect(await readReport(t.pool,reader,id)).toEqual({answer:'cannot_tell'})
   })
 }
 it('linked replacements, erased reader, preserved report, incoming and outgoing block, failed log',async()=>{
    const {by,target,id}=await setup()
    const line=randomUUID(),old=await t.account(line,'closed')
    await erase(old)
    const me=await t.account(line),reader={staff:'s1',account:old.id}
    await t.sql("UPDATE reports SET preserved=true,preserved_at=now(),retain_until=now()+interval '366 days'")
    const ask=()=>readReport(t.pool,reader,id)
    expect(await ask()).toEqual({answer:'cannot_tell'})
    await t.block(by,old)
    expect(await ask()).toEqual({answer:'cannot_tell'})
    await t.withFailingCommit(async()=>{
      expect(await readReport(t.pool,reader,id,{confirmed:true})).toEqual({answer:'not_shown'})
      expect(await declineReport(t.pool,reader,id)).toEqual({answer:'not_shown'})
    })
    expect(await t.lines()).toEqual([])
    await t.block(me,target)
    expect(await ask()).toEqual({answer:'you_know_them'})
    expect(await readReport(t.pool,reader,await t.report(by,old))).toEqual({answer:'about_you'})
 })
 it('m decline, m accept, preserve, Enter and changed question with no duplicate open',async()=>{
   const {reader,me,target,id,by}=await setup()
   await t.friends(me,target)
   const other=await t.report(by,target,{created_at:ago(698),text:'SecondEvidence'})
   await erase(target)
   expect(await livePairOf(t.pool,reader,id)).toEqual({answer:'shown',view:[id,other]})
   expect(await t.lines()).toEqual([])
   const inputs=['1','1','yes','m','','m','yes','p','preserve','','b','b','q']
   const questions=[],pages=[],seen=[]
   await runMenu({pool:t.pool,reader,act:decisionsOn(t.pool,'s1'),adultsOnly:false,retentionDays:30,terminal:{
     width:()=>80,clear(){},print(lines){pages.push(lines.join(' '))},
     async ask(prompt,confirmed){
       if(prompt.includes('Type yes:')){
         questions.push([prompt,confirmed])
         if(questions.length===1)await remove()
       }
       if(pages.at(-1).startsWith('Report:'))seen.push([pages.at(-1).includes('SecondEvidence'),(await t.lines()).filter(x=>x.action==='open_report').length])
       if(!inputs.length)throw Error(prompt)
       return inputs.shift()
     }
   }})
   console.log(questions,seen,await t.lines())
   expect(questions).toEqual([[first,true],[third,true],[third,true]])
   expect(inputs).toEqual([])
   expect(pages.some(p=>p.includes('SecondEvidence')&&p.includes(', preserved'))).toBe(true)
   expect(seen.every(([second,n])=>n>=(second?2:1))).toBe(true)
   expect((await t.sql('SELECT staff,action,report_id,account_id,reason,suspended_until FROM staff_log WHERE action <> \'list\' ORDER BY n'))).toEqual(
    [['open_report',id],['refused',other],['open_report',other],['preserve',other]].map(([action,report_id])=>({action,report_id,staff:'s1',account_id:null,reason:null,suspended_until:null})))
 })
 it('decline after the cause was withdrawn',async()=>{
    const {reader,target,id}=await setup()
    await erase(target)
    expect(await readReport(t.pool,reader,id)).toEqual({answer:'cannot_tell'})
    // synthetic restoration, no production un-erase route
    await t.sql("UPDATE accounts SET profile_erased_at=null,terms_version='2026-12-16' WHERE id=$1",[target.id])
    expect(await declineReport(t.pool,reader,id)).toEqual({answer:'not_asked'})
    expect(await t.lines()).toEqual([])
 })
 it('retained friend call alongside missing row',async()=>{
    const {by,target}=await setup()
    const f=await t.friends(by,target),call='call_'+'x'.repeat(24)
    await t.sql("UPDATE friendships SET since=now()-interval '709 hours'")
    await t.sql("INSERT INTO calls(id,friendship_id,caller,callee,state,created_at,ring_expires_at,accepted_at) VALUES($1,$2,$3,$4,'ended',$5,$5,$5)",[call,f,by.id,target.id,ago(705)])
    const id=await t.report(by,target,{context:'call',created_at:ago(704),retain_until:ago(-16),call_id:call})
    await erase(target)
    await t.sql('DELETE FROM calls')
    await remove()
    const v=await t.shown(readReport(t.pool,{staff:'s1'},id))
    const screen=reportScreen(v,80)
    console.log(screen)
    expect(v.call.kind).toBe('friend')
    expect(v.friendship).toBe('not_stored')
    expect(screen).toContainEqual(expect.stringMatching(/^Call: friend call/))
    if(process.env.CHECK_COPY)expect(screen).not.toContain('Whether the two were friends is not stored any more.')
 })
 it('erasure and row removal both commit immediately before relationship lookup',async()=>{
   const {me,target,id,reader}=await setup()
   await t.friends(me,target)
   const h=hook('FROM friendships WHERE',true,async()=>{await erase(target);await remove()})
   const answer=await readReport(h.pool,reader,id)
   h.check()
   expect(answer).toEqual({answer:'cannot_tell'})
 })
})
