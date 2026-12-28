it("X1 matrix", async () => {
 routes.clear()
 const cfg=readConfig({...process.env,MIN_CLIENT_VERSION:"1.0.0",CONSENT_V3_ENABLED:"true",LIVEKIT_WEBHOOK_ENABLED:"false"})
 const url=new URL(cfg.DATABASE_URL)
 url.pathname="/yaarian_t056x1a_test"
 const app=buildApp({config:{...cfg,DATABASE_URL:url.href}})
 let entered=0
 app.addHook("preHandler",async()=>{entered++})
 try{
  await app.ready()
  const send=(method,path,payload,type="application/json",version="1.0.0")=>app.inject({method,url:path.replace(/:[a-zA-Z]+/g,"test"),headers:{"Client-Version":version,...(type?{"content-type":type}:{})},...(payload===undefined?{}:{payload})})
  const large="{}".padEnd(16385)
  const statuses=await Promise.all([...routes.keys()].map(async route=>{
   const [method,path]=route.split(" ")
   const r=await send(method,path,large)
   return [route,r.statusCode,r.body]
  }))
  console.log("EFFECTIVE",JSON.stringify(statuses),"entered",entered)
  if(process.env.CASE==="head"){
   expect(entered).toBe(0)
   for(const [key,status,body] of statuses) expect([status,body],key).toEqual([413,'{"error":"bad_request"}'])
  }
  for(const [path,payload,type,version] of [
    [PROFILE,undefined,""],[PROFILE,""],[PROFILE,"{}"],[PROFILE,"{"],[PROFILE,"{}".padEnd(16384)],[PROFILE,"hi","text/plain"],[PROFILE,"hi","application/octet-stream"],[PROFILE,"{}","application/json","0.9.0"],
    ["/v1/reports","{}","application/json","0.9.0"],[PROFILE,large,"application/json","0.9.0"],[PROFILE,large,"application/octet-stream"],[PROFILE,large,"text/plain"],["/v1/reports",large,"application/json","0.9.0"]
  ]){
    const r=await send(path===PROFILE?"PUT":"POST",path,payload,type,version)
    console.log("ORDER",path,payload?.length,type,version,r.statusCode,r.body)
  }
 }finally{await app.close()}
})
