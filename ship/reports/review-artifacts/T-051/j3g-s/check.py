from run import *
run('process',['node','--import','tsx',str(d/'process.mjs')])
js('pool',admin+"""
import {createAppPool} from './src/app.ts';
import {runSmallCleanOnce} from './src/auth/small-clean.ts';
url.pathname='/yaarian_j3gs_test';
const p=createAppPool(url.href,1);
const c=await p.connect();
let calls=0;const connect=p.connect.bind(p);p.connect=()=>{calls++;return connect()};
const t=Date.now();const warnings=[];
try{await runSmallCleanOnce(p,w=>warnings.push(w));console.log({calls,ms:Date.now()-t,warnings,waiting:p.waitingCount})}
finally{c.release();await p.end();await admin.end()}
calls=0;await runSmallCleanOnce(p,console.log);console.log('ended',calls);
""")
old=Path('/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-051/j3f-s/run.py').read_text()
js('errors',old.split("js('errors',"+'"'*3)[1].split('"'*3)[0])
run('scan',vit+['src/lock-sites.c-key','src/lock-sites.talk.test','src/lock-sites.test.ts','--disableConsoleIntercept'])

