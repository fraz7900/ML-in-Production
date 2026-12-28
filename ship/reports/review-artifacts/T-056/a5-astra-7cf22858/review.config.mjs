import {execFileSync} from "node:child_process";
import {readFileSync} from "node:fs";
const sw="files-switch",off="files-off",ground="safety/erase/files-ground";
const cases=readFileSync(new URL("./cases.ts",import.meta.url),"utf8");
const versions={"astra-base":"92439e08e825c68b55fb8ca9a276933ed88931bf","astra-r1":"3e5c3945fd132d09a01ab0f2a461fa2c3d361107"};
const mod=(key)=>process.cwd()+"/src/"+key+".ts";
const standby='expect(files.idleCount).toBe(1);';
const before='const names = (await suite.pool.query';
const sample='.rows.map((r) => r.name);';
const second='const second = attemptOn(other, [DROP_BYTES, bytesOf("f", "626262")]);';
const held='const other = await suite.pool.connect();';
const oldName='"yaarian_files"';
const marker="astra_a5r2_waiting";
const app="app", cfg="config";
function project(name,groupOrder,files,edits={}) {
  return {root:process.cwd(),test:{name,sequence:{groupOrder},include:files.map(f=>"src/"+f+".test.ts"),hookTimeout:40000,testTimeout:30000},
  plugins:[{name:"astra-"+name,enforce:"pre",
    resolveId(id){if(Object.hasOwn(versions,id))return mod(id)},
    load(id){for(const [k,v] of Object.entries(versions))if(id===mod(k))return execFileSync("git",["show",v+":projects/yaarian/services/backend/src/config.ts"],{encoding:"utf8"})},
    transform(source,id){
      for(const [f,changes] of Object.entries(edits)){
        if(!id.endsWith("/src/"+f+([app,cfg].includes(f)?".ts":".test.ts")))continue;
        for(const [needle,change] of changes){
          if(source.split(needle).length!==2)throw Error("source drift "+name+" "+needle);
          source=source.replace(needle,()=>change);
        }
        console.log("TRANSFORM",name,f);
        return source+'\nconsole.log("LOADED '+name+' '+f+'");\n';
      }
    }
  }]};
}
function overlap(name,order,old){
  const idle=old?"yaarian_files":"yaarian_test_handed_in";
  return project(name,order,[sw,off],{
    [sw]:[
      ...(old?[['"yaarian_test_handed_in"',oldName]]:[]),
      ["const { rows: [own] }",`
        const watching=async()=> (await shared.query("SELECT pid FROM pg_stat_activity WHERE datname=current_database() AND application_name='${marker}'")).rowCount;
        await expect.poll(watching,{timeout:15000}).toBe(1);
        const { rows: [own] }`],
      [standby,standby+`
        console.log("HELD",own.pid,files.options.application_name);
        await expect.poll(watching,{timeout:8000}).toBe(0);
        expect(files.idleCount).toBe(1);`]],
    [off]:[
      [before,`
        const witness=await suite.pool.connect();
        await witness.query("SET application_name='${marker}'");
        let seen;
        try {
          await expect.poll(async()=>{
            seen=(await witness.query("SELECT pid FROM pg_stat_activity WHERE datname=current_database() AND application_name='${idle}' AND state='idle'")).rows;
            return seen.length
          },{timeout:15000}).toBe(1);
          console.log("OBSERVED",seen[0].pid,"${idle}");
          ${before}`],
      [sample,sample+` expect(names).toContain("${idle}");
        await witness.query("RESET application_name"); witness.release(); seen=null;`],
      ['"yaarian_pre_auth", "yaarian_ready"]);','"yaarian_pre_auth", "yaarian_ready"]); } finally { if(seen!==null)witness.release(true); }']]
  });
}
const controls=[
  project("off-before",1,[off]),project("switch-middle",2,[sw]),project("off-after",3,[off]),
  overlap("parallel",4,false),
  project("oracle",5,[sw],{[sw]:[['const LIMITS =',cases+'\nconst LIMITS =']]}),
  project("two-real-waiters",5,[ground],{[ground]:[[second,second+`
    const third=await suite.pool.connect();
    const thirdPid=(await third.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
    const decoy=third.query("SELECT 1 FROM files WHERE id='f' FOR UPDATE").finally(()=>third.release());
    await expect.poll(async()=> (await suite.pool.query("SELECT $1::int = ANY(pg_blocking_pids($2)) AS ok",[holder.pid,thirdPid])).rows[0].ok).toBe(true);
    console.log("BOTH WAIT",end,holder.pid,waiter.pid,thirdPid);`],
    ['await first.query(end);','await first.query(end); await decoy;']]})
];
const skipNamed='for (const partition of distinctPools) { if(partition.options.application_name==="yaarian_files") {console.log("BYPASSED named listener"); continue;}';
const loop="for (const partition of distinctPools) {";
const faults=[
  overlap("collision",1,true),
  project("close-borrowed",2,[sw],{app:[["const made = options.pool", "if(options.pools?.files) {await options.pools.files.end(); console.log('WRONG OWNER CLOSED');} const made = options.pool"]]}),
  project("suppress-files-log",2,[sw],{app:[[loop,loop+" if(partition===options.pools?.files) continue;"]]}),
  project("wrong-real-name",3,[sw],{app:[[oldName,'"yaarian_other"']]}),
  project("trim-input",3,[sw],{config:[["wholeFromOne = () => z.string()","wholeFromOne = () => z.string().trim()"]]}),
  project("lose-safe-check",4,[sw],{config:[["pipe(z.number().int())","pipe(z.number())"]]}),
  project("coerce-evidence",4,[sw],{config:[["FILES_MAX_EVIDENCE_MB: wholeFromOne()","FILES_MAX_EVIDENCE_MB: integer(1)"]]}),
  project("named-skip-now",5,[sw],{app:[[loop,skipNamed]]}),
  project("named-skip-prior",6,[sw],{app:[[loop,skipNamed]],[sw]:[['"yaarian_test_handed_in"',oldName]]}),
  project("pid-error",7,[ground],{[ground]:[
    [held,held+' ((globalThis as any).leased??=[]).push(other);'],
    ['other.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")','other.query<{ pid: number }>("SELECT pg_backend_pid()/0 AS pid")'],
    ["afterAll(async () => { await suite?.close(); });",`
      afterAll(async()=>{
        const leased=(globalThis as any).leased??[];
        const count=suite.pool.totalCount-suite.pool.idleCount;
        const closed=suite.close();
        await new Promise(done=>setTimeout(done,250));
        console.log("AT TEARDOWN checked out",count,"pool ended",suite.pool.ended);
        for(const c of leased)if(!suite.pool.ended && !suite.pool._idle.some(i=>i.client===c))c.release(true);
        await closed;
        console.log("AFTER RESCUE pool ended",suite.pool.ended);
        expect(count,"no checked out client after PID failure").toBe(0);
      });`]]}),
  ...[false,true].map(decoy=>project(decoy?"false-with-decoy":"false-alone",8,[ground],{[ground]:[
    [second,`
      let resume;
      const gate = new Promise(done=>{resume=done});
      const second=gate.then(()=>attemptOn(other,[DROP_BYTES,bytesOf("f","626262")]));
      (first as any).resume=resume;
      ${decoy?`
      const third=await suite.pool.connect();
      const thirdPid=(await third.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
      const thirdWait=third.query("SELECT 1 FROM file_bytes WHERE file_id='f' FOR UPDATE").finally(()=>third.release());
      await expect.poll(async()=> (await suite.pool.query("SELECT $1::int = ANY(pg_blocking_pids($2)) AS ok",[holder.pid,thirdPid])).rows[0].ok).toBe(true);
      console.log("DECOY WAITS",end,holder.pid,thirdPid,"second idle",waiter.pid);`:'console.log("NO WAITER",end,holder.pid,waiter.pid);'}
      (first as any).done=second;`],
    ['await first.query(end);','await first.query(end); first.resume();'],
    ['first.release();','first.release(); first.resume?.(); await first.done;']
  ]}))
];
export default {test:{sharedViteServer:false,projects:process.env.ASTRA_MODE==="fault"?faults:controls}};
