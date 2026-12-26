import * as S from '../../projects/yaarian/packages/shared/dist/index.js'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import assert from 'node:assert/strict'
const part=(a,b)=>readFileSync('server.ts','utf8').split('\n').slice(a-1,b).join('\n')
const fn=stripTypeScriptTypes(part(57,63)+'\n'+part(69,76).replace('export ','')+'\nasync function insert(row,db,friendshipId,orderedPair,now){\n'+part(282,286)+'\n}')
const {openerOf,requestView,insert}=Function('INTRO_PROMPTS','FriendshipOpener','FriendRequest',fn+'\nreturn {openerOf,requestView,insert}')(S.INTRO_PROMPTS,S.FriendshipOpener,S.FriendRequest)
const id=(t,c)=>t+'_'+c.repeat(22)
for(const [key,p] of Object.entries(S.INTRO_PROMPTS)){
 const row={id:id('freq','r'),sender:id('acct','z'),recipient:id('acct','a'),intro_prompt_id:key,intro_language:p.placeholder==='language'?'ur':null,intro_interest:p.placeholder==='interest'?'music':null,status:'accepted',created_at:new Date(),expires_at:new Date()}
 for(const kind of p.placeholder?[p.kind,'question']:[p.kind]){
 const original=p.kind
 p.kind=kind
 let params
 await insert(row,{query:(_,args)=>{params=args}},id('fshp','b'),(a,b)=>[a,b].sort(),new Date())
 const [fid,,,since,opener_asked_by,opener_prompt_id,opener_language,opener_interest]=params
 const friendship={id:fid,friend:row.sender,friendHandle:'test_friend',since:since.toISOString(),...openerOf({opener_asked_by,opener_prompt_id,opener_language,opener_interest})}
 assert.equal(!!friendship.opener,kind==='question')
 const request=requestView(row)
 S.FriendRequestAnswer.parse({...request,friendship})
 if(kind==='question'&&p.placeholder){
 const bad=p.placeholder==='language'?{introLanguage:'en'}:{introInterest:'books'}
 assert(!S.FriendRequestAnswer.safeParse({...request,friendship:{...friendship,opener:{...friendship.opener,...bad}}}).success)
 }
 console.log(key,kind,p.placeholder,'ok')
 p.kind=original
 }
}
