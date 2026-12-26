from run import *
import time
for _ in range(600):
 if (d/'drop.log').exists() and 'DROP' in (d/'drop.log').read_text():break
 time.sleep(1)
else:raise RuntimeError('Previous tests have not finished')
src=(be/'src/index-shutdown.test.ts').read_text()
a=src[src.index('  let hole = false;'):src.index('        proxy.silence();')]
b=a.replace('let hole = false;', '''let hole = false;
  let mark!: () => void;
  const tick = new Promise<void>(r => { mark = r; });
  let armed = false;''').replace('if (!hole) to.write(chunk);', '''if (!hole) { to.write(chunk);
      if(armed && to===far && chunk.includes("SELECT call_id FROM room_cleanup WHERE retry_at")) {
        proofOfLoad('''+json.dumps(str(proof))+''',"room_cleanup in flight\\n");
        armed = false; mark();
      } }''').replace('silence: () =>','align: () => { armed=true; return tick; }, silence: () =>').replace('await pause(300);','await pause(300); await Promise.race([proxy.align(),pause(3000).then(()=>{throw Error("no tick")})]);')
try:
 fault('busy',i,a,b,i,'falls silent')
 fault('busyControl',i,src,src.replace(a,b).replace('SIGNAL_EXIT_LIMIT_MS = 40_000','SIGNAL_EXIT_LIMIT_MS = 50_000').replace('child.kill("SIGTERM");','const signalled=elapsedClock(); child.kill("SIGTERM");').replace('return { ...result, postCloseMs:', 'proofOfLoad('+json.dumps(str(proof))+',JSON.stringify({signalMs:result.at-signalled,closeMs:result.at-Number(closedAt),code:result.code})+"\\n"); return { ...result, postCloseMs:'),i,'falls silent')
 fault('midway',i,'proxy.silence();','throw new Error("stop after websocket open");',i,'falls silent')
finally:
 js('dropTiming',admin+"""url.pathname='/yaarian_j3is_test';const p=new Pool({connectionString:url.href});
 try{console.log('remaining schemas',(await p.query("SELECT nspname FROM pg_namespace WHERE nspname LIKE 'suite%'")).rows)}finally{await p.end()}
 try{console.log((await admin.query("DROP DATABASE yaarian_j3is_test")).command)}finally{await admin.end()}""").check_returncode()
