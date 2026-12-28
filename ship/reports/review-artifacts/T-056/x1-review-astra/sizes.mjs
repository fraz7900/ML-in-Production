import * as s from "../../projects/yaarian/packages/shared/dist/index.js"
const id=p=>p+"_"+"a".repeat(64), friendshipId=id("fshp"),to=id("acct"),callId=id("call"), uuid=crypto.randomUUID(), n=Number.MAX_SAFE_INTEGER
const interests=Array(s.MAX_INTERESTS).fill("a".repeat(32)),languages=Array(s.MAX_LANGUAGES).fill("xyz")
const text=" ".repeat(20000)+"𐐀".repeat(500)+" ".repeat(20000)
const bio="𐐀".repeat(s.BIO_MAX_LENGTH)
const samples={
 RegisterRequest:{installId:uuid,clientVersion:"9999.9999.9999",handle:"z".repeat(20),declaredAdult:true,acceptedTermsVersion:"2026-12-27"},
 ProfileUpdate:{interests,languages,bio},
 FriendRequestCreate:{to,introPromptId:"shared_interest",introInterest:interests[0]},
 FriendRequestAction:{requestId:id("freq"),action:"decline"},
 SendChatMessage:{friendshipId,text},
 CallConsentUpdate:{friendshipId,enabled:false},
 CallConsentConfirm:{receipt:"cr1_"+"A".repeat(342)},
 OrderedConsentUpdate:{friendshipId,enabled:false,writer:uuid,op:uuid,base:n,era:n,writeSeq:n},
 CallSettingsUpdate:{receiveCalls:false,quietHours:{startUtcMinute:1439,endUtcMinute:1438}},
 CallRequest:{friendshipId},CallAction:{callId,action:"decline"},Block:{accountId:to},
 Report:{targetAccountId:to,text,messageId:id("msg"),context:"chat",category:"threats_or_violence"},
 TalkRequestCreate:{to,kind:"practice",language:"xyz",promptId:"practice_beginner",idempotencyKey:uuid},
 TalkRequestAction:{requestId:id("treq"),action:"decline"},
 PracticeSettings:{requestsOn:false},RoomTokenRequest:{callId}
}
function size(name,obj){
 const json=JSON.stringify(s[name].parse(obj))
 const escaped=json.replace(/"[^"]*"/g,v=>'"'+v.slice(1,-1).replace(/[\s\S]/g,c=>"\\u"+c.charCodeAt(0).toString(16).padStart(4,"0"))+'"')
 if(json!==JSON.stringify(JSON.parse(escaped)))throw Error(name)
 console.log(name,Buffer.byteLength(json),escaped.length)
}
for(const [name,obj] of Object.entries(samples))size(name,obj)
size("ProfileUpdate",{bio,interests:Array(10).fill("urdu-poetry"),languages:Array(5).fill("en")})
for(const name of ["Report","SendChatMessage"])console.log(name,"escaped controls",Buffer.byteLength(JSON.stringify(s[name].parse({...samples[name],text:"\u0001".repeat(1000)}))))
const q=s.DiscoveryQuery.parse({interests,languages,cursor:"a".repeat(256),limit:50})
console.log("Discovery URL",("/v1/discovery?"+new URLSearchParams(Object.entries(q).flatMap(([k,v])=>[v].flat().map(item=>[k,item])))).length)
