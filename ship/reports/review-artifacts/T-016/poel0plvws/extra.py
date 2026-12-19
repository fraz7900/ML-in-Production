from pathlib import Path
import os,shutil
root=Path(os.environ['H'])/'services/backend'
a=Path(os.environ['A'])/'poel0plvws'
for name in ('extra','both','parallel','norelease'):
 p=Path(name)
 shutil.copytree(root,p,ignore=shutil.ignore_patterns('node_modules'))
 f=p/'src/backend.test.ts'
 s=f.read_text()
 i=s.index('  it("F-T-016-1:')
 f.write_text(s[:i]+(a/'forward.inc').read_text()+(a/'recovery.inc').read_text()+s[i:])
 if name in ('parallel','both'):
  f=p/'src/delivery.ts'
  s=f.read_text().replace('for (const send of [...(this.listeners.get(account) ?? [])]) await send(frame, authorize, ring);','await Promise.all([...(this.listeners.get(account) ?? [])].map(send=>send(frame,authorize,ring)));')
  if name=='both': s=s.replace('new Gate(WORKERS)','new Gate(100)')
  f.write_text(s)
 if name=='norelease':
  f=p/'src/calls/routes.ts'
  f.write_text(f.read_text().replace('if (pending.state !== "released")','if (true)'))
 if name=='extra':
  f=p/'src/delivery.test.ts'
  s=f.read_text()
  i=s.index('    const delivered: string[] = [];')
  j=s.index('  }, 10_000);',i)
  s=s[:i]+'''    peak=0;
    for(let i=0;i<4;i++)delivery.voip(`standard-${i}`,ringing);
    await expect.poll(()=>peak).toBeGreaterThan(0);
    expect(dropped).toHaveBeenCalledTimes(8);
'''+s[j:]
  f.write_text(s)
