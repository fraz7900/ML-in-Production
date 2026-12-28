import {expect,it} from 'vitest'
import {pair,seed,people,suite,removed,line,step,sql} from './fixture'
import {snapshot} from '@src/db'
import {mintPrecheck} from '@src/rooms/mint-precheck'
import {readMintSnapshot,sameMintSnapshot} from '@src/rooms/mint-snapshot'
import {mintPrecheck as base} from './base-mint-precheck'
import {readMintSnapshot as oldRead} from './base-mint-snapshot'
import {seedPracticeCall} from '@src/test-practice-call'
const answer=async(fn,db,id,viewer,enabled)=>{
 try{
  const r=await fn(db,{config:{...suite.config,FRIEND_CALLS_ENABLED:enabled}},id,viewer,'fixture')
  return ['ok',r.due]
 }catch(e){if(!e.status)throw e;return [e.status,e.code,e.commit,e.logCode]}
}
it('compare head to base on same snapshots',async()=>{
 const p=await pair(),third=await people.person()
 let n=0
 async function compare(id,label,enabled=true){
  await snapshot(suite.pool,async db=>{
   const prior=await oldRead(db,id),current=await readMintSnapshot(db,id)
   expect(current).toEqual(prior)
   const outcomes=[]
   for(const user of [p.caller,p.callee,third]){
    const result=await answer(mintPrecheck,db,id,user.accountId,enabled)
    expect(result).toEqual(await answer(base,db,id,user.accountId,enabled))
    if(prior)expect(sameMintSnapshot(prior,await readMintSnapshot(db,id,user.accountId))).toBe(true)
    outcomes.push(result);n++
   }
   console.log(label,JSON.stringify(outcomes))
  })
 }
 for(const state of ['expired','cancelled','declined','ended','ringing']){
  const [id]=await seed(p,state);await compare(id,state)
  if(state==='ringing'){await people.ringOut(suite.pool,id);await compare(id,'overdue ring');await sql("UPDATE calls SET state='expired' WHERE id=$1",[id])}
 }
 const [id]=await seed(p,'accepted')
 await compare(id,'accepted');await compare(id,'feature off',false)
 await sql('DELETE FROM consents WHERE friendship_id=$1',[p.id]);await compare(id,'consent removed')
 await sql("UPDATE calls SET accepted_at=now()-interval '1 day' WHERE id=$1",[id]);await compare(id,'overdue accepted')
 await sql("UPDATE calls SET state='ended' WHERE id=$1",[id])
 await removed(p.id,49);await line(-48);await compare(id,'old');await step(p.id);await compare(id,'erased')
 for(const kind of ['practice','open']){
  const r=await seedPracticeCall(suite.pool,p.caller.accountId,p.callee.accountId,{kind,state:'ended',endedAt:new Date(),endKind:'hangup'})
  await compare(r.callId,kind)
 }
 expect(n).toBe(42)
})
