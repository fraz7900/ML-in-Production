export const checks=String.raw`
it("mark matrix from independent histories",()=>{
 const {Model}=ReviewModel
 const m=new Model()
 const accounts=(used="no",status="active",profile_set=false)=>({id:"x",used,status,profile_set,profile_erased_at:null})
 const snap=(x,requests)=>new Map([["accounts",new Map([["x",x],["y",{...accounts("reached"),id:"y"}]])],["friend_requests",new Map(requests.map(r=>[r.id,r]))]])
 const got=(status,held=false,id="1")=>({sender:"y",recipient:"x",held,status,id})
 const sent={...got("pending"),sender:"x",recipient:"y"}
 for(const [label,row,requests,expected] of [
 ["sent",accounts(),[sent],"reached"],["held",accounts(),[got("accepted",true)],"no"],
 ["accepted",accounts(),[got("accepted")],"reached"],["decline",accounts(),[got("declined")],"answered"],
 ["suspended",accounts("no","suspended"),[got("declined")],"answered"],
 ["closed",accounts("no","closed"),[got("declined")],"no"],
 ["higher",accounts("reached"),[got("declined")],"reached"],
 ["profile",accounts("no","active",true),[got("cancelled")],"reached"],
 ["two",accounts(),[got("declined"),got("accepted",false,"2")],"reached"]]){
   let prev=snap(row,requests)
   for(let i=0;i<requests.length;i++){
    const next=snap({...row,used:expected},requests.slice(i+1))
    expect(m.mark("x",prev),label).toBe(expected)
    expect(m.marked(prev,next),label).toContain("x")
    prev=next
   }
 }
})
it("ECONNRESET during COMMIT must be reported",async()=>{
 const w=await world(0)
 try {
  const flags=[]
  const client={query:async q=>{if(q==="COMMIT")throw Object.assign(new Error("lost"),{code:"ECONNRESET"})}}
  const pool=w.db.watched({connect:async()=>client},async flag=>{if(flag)flags.push(flag)})
  const c=await pool.connect()
  await c.query("BEGIN")
  await expect(c.query("COMMIT")).rejects.toThrow("lost")
  expect(flags,"lost answer unreported").toHaveLength(1)
 } finally {await w.close()}
},60000)
import * as ReviewModel from "./test-s7-model.js"
`
export const wire=[
 ["src/safety/erase/test-s7-world.ts","const sent = new Set<string>();",`const sent = new Set<string>();
 let wirePhase=""
 const actual=new Set<string>()
 app.inject=new Proxy(app.inject,{apply(fn,ctx,args){
   const req=args[0]
   if(wirePhase){
     const entry=wirePhase+" "+req.method+" "+req.url.replace(/\\/(?:fshp|call|freq|treq)_[^/]+/g,"/:id")
     actual.add(entry)
     s7Proof("inject "+wirePhase+" "+req.method+" "+req.url)
   }
   return Reflect.apply(fn,ctx,args)
 }})`],
 ["src/safety/erase/test-s7-world.ts","const tried = (method:",`wirePhase=phase
 s7Proof("probe "+phase+" "+name(me)+" "+name(other)+" "+f+" calls="+calls.join(",")+" requests="+asked.join(","))
 const tried = (method:`],
 ["src/safety/erase/test-s7-world.ts","const close = async () => {",`const close = async () => {
   s7Proof("mismatch "+JSON.stringify([...sent].filter(x=>!actual.has(x)))+" sent.size="+sent.size+" actual.size="+actual.size)`],
 ["src/safety/erase/test-s7-world.ts","const first = last;",`const first = last;
 s7Proof("round "+m.v+" hash ages="+[...m.deleted.values()].map(t=>m.v-t)+" code ages="+[...m.codes.values()].map(c=>m.v-c.expires))`],
 ["src/safety/erase/test-s7-world.ts",'await only("blocks", () => send("POST", "/v1/blocks", me, { accountId: other.accountId }));',`await only("blocks", () => send("POST", "/v1/blocks", me, { accountId: other.accountId }));
 wirePhase=""`]
]
