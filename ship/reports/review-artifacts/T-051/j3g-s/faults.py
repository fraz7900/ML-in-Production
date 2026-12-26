from run import *
old=Path('/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-051')
def read(file,key):
 return json.loads(sp.check_output(['node','--input-type=module','-e',f'import {{{key}}} from "{old/file}";console.log(JSON.stringify({key}))']))
cases=read('j3f-o/faults.mjs','faults')
up=read('j3e-o/faults.mjs','FAULTS')
c='src/auth/small-clean.ts'
t='src/auth/small-clean.test.ts'
s='src/stop-shutdown.test.ts'
i='src/index-shutdown.test.ts'
r='src/auth/revocations.ts'
cases.update(twoOnly=[c,'setInterval(trigger, SMALL_CLEAN_INTERVAL_MS)','setTimeout(trigger, SMALL_CLEAN_INTERVAL_MS)',t],
yieldOnce=[c,'await inFlight;','await Promise.resolve();',t],
delay=['src/delivery.ts','await revocations.listen();','await new Promise(r=>setTimeout(r,5100)); await revocations.listen();',s],
second=[r,'if (this.also) await','if (false) await',s],
duplicate=[r,'LISTEN ${this.also.channel}','LISTEN yaarian_session_revocation',s],
early=['src/app.ts','upgraded.add(socket);','socket.destroy();',s],
digits=[i,'Date.now().toString(36)','Date.UTC(2026,11,26,0,0,0,0).toString(36)',i])
for k in ('setNeverEmptied','defaultIs5s'):
 f,a,b=up[k]['edits'][0];cases[k]=['src/'+f,a,b,'src/upgrade.test.ts']
for name in sys.argv[2:]:
 f,a,b,test=cases[name]
 if name=='digits':
  b='(1798243220313).toString(36)'
  print(b,flush=True)
 pattern={t:'520/521|521/611|622:',s:'481/451' if name=='early' else '463:',i:'falls silent','src/upgrade.test.ts':'471:'}.get(test,'.')
 os.environ['CASE']=json.dumps(dict(name=name,file=f,a=a,b=b))
 p=run(name,vit+['--config',str(d/'config.mjs'),test,'-t',pattern])
 if name not in (d/'loaded.log').read_text().splitlines():raise Exception('not loaded')
