import {readFileSync} from "node:fs";
const cases = readFileSync(new URL("./cases.ts", import.meta.url),"utf8");
const app="/src/app.ts", config="/src/config.ts", sw="files-switch", off="files-off", ground="safety/erase/files-ground";
const parser = `
    app.register(async (scope) => {
      scope.addContentTypeParser("image/jpeg", {parseAs:"buffer"}, (_req,body,done)=>done(null,body));
      scope.options("/v1/me/avatar", async () => ({ok:true}));
    });
`;
const checks = [
 ["extra",sw, "/src/files-switch.test.ts", 'const LIMITS =', 'const LIMITS =',cases],
 ["size",sw, app, 'createAppPool(url, FILES_POOL_SIZE,', 'createAppPool(url, 2,'],
 ["staff",sw, config, 'STAFF_POOL_SIZE + (config.FILES', '0 + (config.FILES'],
 ["missing",sw, config,'FILES_MAX_EVIDENCE_MB: integer(1).optional()', 'FILES_MAX_EVIDENCE_MB: integer(1).default(25)'],
 ["owners",sw, app,'? [] : distinctPools;', '? [pools.files!] : distinctPools;'],
 ["alias",off, app, 'const readyPool = createReadyPool', 'new pg.Pool({application_name:"other"}); const readyPool = createReadyPool', 'import pg from "pg";'],
 ["options",off, app,'registerProfiles(app, services);','registerProfiles(app, services);'+parser],
 ["v3",off, app,'registerProfiles(app, services);','registerProfiles(app, services); if(config.CONSENT_V3_ENABLED) '+parser.replace("scope.options","scope.put")],
 ["object",off, '/shared/dist/chat.js','    sentAt: UtcTimestamp,\n});','    sentAt: UtcTimestamp,\n}).catchall(z.strictObject({id:z.string()}));'],
 ["mixed","staff/read-shape",'/src/staff/read.ts', 'END AS handle, a.status,',
  "END AS handle, (SELECT replace(encode(bytes,'hex'),'d','D') FROM report_copies LIMIT 1) AS status,"],
 ["decoy",ground,'/src/safety/erase/files-ground.test.ts',
  'const second = attempt(DROP_BYTES, bytesOf("f", "626262"));',
  `// Only a third connection waits on the first. The actual transaction runs after release.
  const third = suite.pool.query("SELECT 1 FROM files WHERE id='f' FOR UPDATE");
  const second = third.then(()=>{ console.log("START second AFTER third", end); return attempt(DROP_BYTES,bytesOf("f","626262")); });`],
 ["cleanup",ground,'/src/safety/erase/files-ground.test.ts',
 'const before = await stored();','if(_state==="no mark") expect("seeded").toBe("intentional interruption"); const before = await stored();'],
];
function project([name,test,suffix,needle,replacement,extra=""]) {
  return {root:process.cwd(),test:{name,include:["src/"+test+".test.ts"],hookTimeout:40000,testTimeout:15000},
    plugins:[{name:"astra-"+name,enforce:"pre",transform(source,id){
      if(id.endsWith(suffix)){
        if(source.split(needle).length!==2)throw Error("drift "+name);
        source=source.replace(needle,()=>replacement)+"\n"+extra+'\nconsole.log("LOADED '+name+'");\n';
        console.log("TRANSFORM",name,id);
      }
      if(id.endsWith("/src/files-off.test.ts") && ["options","v3","object"].includes(name)){
        const proof = name==="object" ?
          'console.log("CATCHALL",ChatMessage.safeParse({...message,picture:{id:"x"}}).success);' :
          'console.log("PROBE '+name+'", (await app.inject({method:"'+(name==="options"?"OPTIONS":"PUT")+'",url:"/v1/me/avatar",headers:{"content-type":"image/jpeg"},payload:Buffer.from([1])})).statusCode);';
        const anchor = name==="object"?'expect([ProfileCard.safeParse':'expect(takingBody.length)';
        source=source.replace(anchor,()=>proof+anchor);
        if(name==="v3") source+=`
          it("ASTRA v3 control",async()=>{
            const db=await isolatedDatabase();
            const other=buildApp({config:{...db.config,CONSENT_V3_ENABLED:true},pool:db.pool,redisPrefix:db.redisPrefix});
            try{
              const answer=await other.inject({method:"PUT",url:"/v1/me/avatar",headers:{"content-type":"image/jpeg"},payload:Buffer.from([1])});
              expect(answer.statusCode).toBe(415);
            }finally{await other.close();await db.close();}
          },40000);`;
      }
      return source;
    }}]};
}
export default {test:{sharedViteServer:false,projects:checks.map(project)}};
