import {execFileSync} from 'node:child_process'
const base = '92439e08e825c68b55fb8ca9a276933ed88931bf'
export default ({mode}) => ({
  test:{testTimeout:15000,hookTimeout:15000},
  plugins:[{name:'cleanup-proof',enforce:'pre', transform(code,id){
    if (!id.endsWith('/src/staff/codes.test.ts')) return
    let s=mode.startsWith("base")?execFileSync('git',['show',base+':projects/yaarian/services/backend/src/staff/codes.test.ts'],{encoding:'utf8'}):code
    s=s.replace('afterEach(async () => {','afterEach(async () => { const began=performance.now(); console.log("ASTRA cleanup", "'+mode+'");')
      .replace('release: () => client.release(),','release: (discard) => {console.log("ASTRA mock release",!!discard,client.processID); suite.pool.once("remove", c=>console.log("ASTRA removed",c.processID)); client.release('+(mode==='repair'?'discard':'')+');},')
      .replace('const logCount =','const logCount =')
    if(mode.startsWith("base")){
      s=s.replace('  });\n\n  const logCount', 'console.log("ASTRA TRUNCATE ms",performance.now()-began);\n  });\n\n  const logCount')
    }else{
      s=s.replace('await own.query(\n        "TRUNCATE', 'const timer = setTimeout(async ()=>{const db=new Client({connectionString:suite.config.DATABASE_URL});await db.connect();try{console.log("ASTRA blocked", (await db.query("SELECT a.wait_event, b.state, b.pid FROM pg_stat_activity a JOIN pg_stat_activity b ON b.pid=ANY(pg_blocking_pids(a.pid)) WHERE a.pid=$1 AND b.datname=current_database()",[own.processID])).rows)}finally{await db.end()}},400); await own.query(\n        "TRUNCATE')
      .replace('    } finally {\n      await own.end();','clearTimeout(timer); console.log("ASTRA TRUNCATE ms",performance.now()-began);\n    } finally {\n      await own.end();')
    }
    console.log('ASTRA instrumented',mode)
    return {code:s,map:null}
  }}]
})
