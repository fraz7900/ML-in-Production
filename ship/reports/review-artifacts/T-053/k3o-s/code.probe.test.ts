import {it,expect} from 'vitest'
import {kit} from './s/kit.js'
it("made and unknown invitation COMMIT, then valid handle",async()=>{
 const k=await kit()
 try{
 const a=await k.people.person()
 for(const lose of [false,true]){
 let lost=false
 const pool={connect:async()=>{
 const c=await k.command.connect();let wrote=false
 return Object.create(c,{release:{value:c.release.bind(c)},query:{writable:true,value:async(q,...args)=>{
 const r=await c.query(q,...args)
 const sql=typeof q==="string"?q:q.text
 if(/INSERT INTO invitations/i.test(sql))wrote=true
 if(lose&&wrote&&sql==="COMMIT"){lost=true;throw Error("lost")}
 return r
 }}})
 }}
 const pages=(await k.stand(["3","no","new",...lose?[]:[""],"4",a.handle,"cancel","q"],{pool})).join("\n").split("<clear>")
 const p=pages.find(p=>p.includes("Type close"))
 expect(lost).toBe(lose)
 expect((await k.lines()).filter(l=>l.action==="invite")).toHaveLength(lose?2:1)
 for(const sentence of lose?["It is not known whether a code was made; nobody can see it.","Make a new one."]:["A code was made."]){
 console.log(sentence,p.split(sentence).length-1)
 expect(p.split(sentence)).toHaveLength(2)
 expect(pages.at(-1)).not.toContain(sentence)
 }
 }
 }finally{await k.close()}
})
